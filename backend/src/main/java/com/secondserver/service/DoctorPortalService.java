package com.secondserver.service;

import com.secondserver.config.DemoMode;
import com.secondserver.dto.*;
import com.secondserver.entity.*;
import com.secondserver.repository.AppointmentSlotRepository;
import com.secondserver.repository.DoctorInvitationRepository;
import com.secondserver.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class DoctorPortalService {
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final int INVITATION_VALIDITY_DAYS = 7;

    private final UserRepository userRepository;
    private final DoctorInvitationRepository invitationRepository;
    private final AppointmentSlotRepository slotRepository;
    private final DemoMode demoMode;

    @Transactional
    public DoctorInviteResponse inviteDoctor(String businessEmail, DoctorInviteRequest request) {
        User business = lockBusiness(requireBusiness(businessEmail));
        requireActiveSubscription(business);
        String email = request.getEmail().trim().toLowerCase(Locale.ROOT);

        if (userRepository.existsByEmail(email)) {
            throw new IllegalArgumentException("An account already exists for this email.");
        }
        if (invitationRepository.existsByBusinessIdAndEmailIgnoreCaseAndStatusIn(
                business.getId(), email, List.of(InvitationStatus.PENDING, InvitationStatus.APPROVED))) {
            throw new IllegalArgumentException("A pending invitation already exists for this email.");
        }
        requireAvailableSeat(business);

        byte[] randomToken = new byte[32];
        SECURE_RANDOM.nextBytes(randomToken);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(randomToken);
        LocalDateTime now = LocalDateTime.now();
        DoctorInvitation invitation = invitationRepository.save(DoctorInvitation.builder()
                .businessId(business.getId())
                .fullName(request.getFullName().trim())
                .email(email)
                .department(request.getDepartment().trim())
                .phone(request.getPhone() == null ? null : request.getPhone().trim())
                .licenseNumber(request.getLicenseNumber() == null ? null : request.getLicenseNumber().trim())
                .tokenHash(hashToken(rawToken))
                .status(InvitationStatus.PENDING)
                .createdAt(now)
                .expiresAt(now.plusDays(INVITATION_VALIDITY_DAYS))
                .build());

        return DoctorInviteResponse.builder()
                .id(invitation.getId())
                .fullName(invitation.getFullName())
                .email(invitation.getEmail())
                .department(invitation.getDepartment())
                .phone(invitation.getPhone())
                .licenseNumber(invitation.getLicenseNumber())
                .status(invitation.getStatus().name())
                .activationToken(rawToken)
                .expiresAt(invitation.getExpiresAt())
                .build();
    }

    @Transactional
    public DoctorInviteResponse regenerateInvitationLink(String businessEmail, Long invitationId) {
        User business = lockBusiness(requireBusiness(businessEmail));
        requireActiveSubscription(business);
        DoctorInvitation invitation = invitationRepository.findById(invitationId)
                .orElseThrow(() -> new IllegalArgumentException("Invitation not found."));
        if (!business.getId().equals(invitation.getBusinessId()) ||
                invitation.getStatus() != InvitationStatus.APPROVED ||
                !invitation.getExpiresAt().isAfter(LocalDateTime.now())) {
            throw new IllegalArgumentException("Invitation not found.");
        }

        byte[] randomToken = new byte[32];
        SECURE_RANDOM.nextBytes(randomToken);
        String rawToken = Base64.getUrlEncoder().withoutPadding().encodeToString(randomToken);
        invitation.setTokenHash(hashToken(rawToken));
        invitation.setExpiresAt(LocalDateTime.now().plusDays(INVITATION_VALIDITY_DAYS));
        invitationRepository.save(invitation);
        return DoctorInviteResponse.builder()
                .id(invitation.getId())
                .fullName(invitation.getFullName())
                .email(invitation.getEmail())
                .department(invitation.getDepartment())
                .phone(invitation.getPhone())
                .licenseNumber(invitation.getLicenseNumber())
                .status(invitation.getStatus().name())
                .activationToken(rawToken)
                .expiresAt(invitation.getExpiresAt())
                .build();
    }

    @Transactional
    public List<DoctorTeamMemberResponse> getTeam(String businessEmail) {
        User business = requireBusiness(businessEmail);
        LocalDateTime now = LocalDateTime.now();
        List<DoctorTeamMemberResponse> team = new ArrayList<>();

        for (DoctorInvitation invitation : invitationRepository.findByBusinessIdOrderByCreatedAtDesc(business.getId())) {
            if ((invitation.getStatus() == InvitationStatus.PENDING ||
                    invitation.getStatus() == InvitationStatus.APPROVED) &&
                    !invitation.getExpiresAt().isAfter(now)) {
                invitation.setStatus(InvitationStatus.EXPIRED);
                invitationRepository.save(invitation);
            }
            if (invitation.getStatus() == InvitationStatus.PENDING ||
                    invitation.getStatus() == InvitationStatus.APPROVED ||
                    invitation.getStatus() == InvitationStatus.PENDING_APPROVAL) {
                team.add(DoctorTeamMemberResponse.builder()
                        .id(invitation.getId())
                        .kind("INVITATION")
                        .fullName(invitation.getFullName())
                        .email(invitation.getEmail())
                        .department(invitation.getDepartment())
                        .phone(invitation.getPhone())
                        .licenseNumber(invitation.getLicenseNumber())
                        .status(invitation.getStatus().name())
                        .createdAt(invitation.getCreatedAt())
                        .build());
            }
        }

        for (User doctor : userRepository.findByBusinessIdAndRoleOrderByFullNameAsc(business.getId(), Role.DOCTOR)) {
            team.add(DoctorTeamMemberResponse.builder()
                    .id(doctor.getId())
                    .kind("DOCTOR")
                    .fullName(doctor.getFullName())
                    .email(doctor.getEmail())
                    .department(doctor.getDepartment())
                    .phone(doctor.getPhone())
                    .licenseNumber(doctor.getLicenseNumber())
                    .status(doctor.isActive() ? "ACTIVE" : "REVOKED")
                    .build());
        }
        return team;
    }

    @Transactional
    public List<DoctorVerificationResponse> getPendingDoctorVerifications() {
        List<DoctorVerificationResponse> pending = new ArrayList<>();
        List<DoctorInvitation> invitations = new ArrayList<>();
        LocalDateTime now = LocalDateTime.now();
        for (DoctorInvitation invitation : invitationRepository.findByStatusOrderByCreatedAtDesc(InvitationStatus.PENDING)) {
            if (!invitation.getExpiresAt().isAfter(now)) {
                invitation.setStatus(InvitationStatus.EXPIRED);
                invitationRepository.save(invitation);
            } else {
                invitations.add(invitation);
            }
        }
        invitations.addAll(invitationRepository.findByStatusOrderByCreatedAtDesc(InvitationStatus.PENDING_APPROVAL));
        invitations.sort((first, second) -> second.getCreatedAt().compareTo(first.getCreatedAt()));

        for (DoctorInvitation invitation : invitations) {
            User hospital = userRepository.findById(invitation.getBusinessId()).orElse(null);
            pending.add(DoctorVerificationResponse.builder()
                    .invitationId(invitation.getId())
                    .doctorId(invitation.getClaimedUserId())
                    .fullName(invitation.getFullName())
                    .email(invitation.getEmail())
                    .department(invitation.getDepartment())
                    .phone(invitation.getPhone())
                    .licenseNumber(invitation.getLicenseNumber())
                    .businessId(invitation.getBusinessId())
                    .hospitalName(hospital == null ? "Unknown hospital" : hospital.getBusinessName())
                    .status(invitation.getStatus().name())
                    .createdAt(invitation.getCreatedAt())
                    .build());
        }
        return pending;
    }

    @Transactional
    public void approveDoctor(Long invitationId) {
        DoctorInvitation invitation = invitationRepository.findById(invitationId)
                .orElseThrow(() -> new IllegalArgumentException("Doctor verification request not found."));
        if (invitation.getStatus() == InvitationStatus.PENDING) {
            if (!invitation.getExpiresAt().isAfter(LocalDateTime.now())) {
                invitation.setStatus(InvitationStatus.EXPIRED);
                invitationRepository.save(invitation);
                throw new IllegalArgumentException("This doctor invitation has expired.");
            }
            invitation.setStatus(InvitationStatus.APPROVED);
            invitationRepository.save(invitation);
            return;
        }
        if (invitation.getStatus() != InvitationStatus.PENDING_APPROVAL) {
            throw new IllegalArgumentException("This doctor verification request is no longer pending.");
        }
        if (invitation.getClaimedUserId() == null) {
            throw new IllegalArgumentException("The doctor account has not been activated.");
        }
        User business = lockBusiness(userRepository.findById(invitation.getBusinessId())
                .orElseThrow(() -> new IllegalArgumentException("The hospital could not be found.")));
        requireActiveSubscription(business);
        requireAvailableSeat(business);
        User doctor = userRepository.findById(invitation.getClaimedUserId())
                .orElseThrow(() -> new IllegalArgumentException("The doctor account could not be found."));
        doctor.setVerified(true);
        doctor.setActive(true);
        userRepository.save(doctor);
        invitation.setStatus(InvitationStatus.ACCEPTED);
        invitationRepository.save(invitation);
    }

    @Transactional
    public void rejectDoctor(Long invitationId) {
        DoctorInvitation invitation = invitationRepository.findById(invitationId)
                .orElseThrow(() -> new IllegalArgumentException("Doctor verification request not found."));
        if (invitation.getStatus() != InvitationStatus.PENDING &&
                invitation.getStatus() != InvitationStatus.APPROVED &&
                invitation.getStatus() != InvitationStatus.PENDING_APPROVAL) {
            throw new IllegalArgumentException("This doctor verification request is no longer pending.");
        }
        if (invitation.getClaimedUserId() != null) {
            userRepository.findById(invitation.getClaimedUserId()).ifPresent(doctor -> {
                doctor.setVerified(false);
                doctor.setActive(false);
                userRepository.save(doctor);
            });
        }
        invitation.setStatus(InvitationStatus.REJECTED);
        invitationRepository.save(invitation);
    }

    @Transactional
    public void revokeMember(String businessEmail, String kind, Long id) {
        User business = requireBusiness(businessEmail);
        if ("INVITATION".equals(kind)) {
            DoctorInvitation invitation = invitationRepository.findById(id)
                    .orElseThrow(() -> new IllegalArgumentException("Invitation not found."));
            if (!invitation.getBusinessId().equals(business.getId())) {
                throw new IllegalArgumentException("Invitation not found.");
            }
            if (invitation.getStatus() == InvitationStatus.PENDING ||
                    invitation.getStatus() == InvitationStatus.APPROVED ||
                    invitation.getStatus() == InvitationStatus.PENDING_APPROVAL) {
                if (invitation.getClaimedUserId() != null) {
                    userRepository.findById(invitation.getClaimedUserId()).ifPresent(doctor -> {
                        doctor.setActive(false);
                        doctor.setVerified(false);
                        userRepository.save(doctor);
                    });
                }
                invitation.setStatus(InvitationStatus.REVOKED);
                invitationRepository.save(invitation);
            }
            return;
        }
        if (!"DOCTOR".equals(kind)) {
            throw new IllegalArgumentException("Unknown team member type.");
        }

        User doctor = userRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Doctor not found."));
        if (doctor.getRole() != Role.DOCTOR || !business.getId().equals(doctor.getBusinessId())) {
            throw new IllegalArgumentException("Doctor not found.");
        }
        doctor.setActive(false);
        userRepository.save(doctor);
    }

    @Transactional
    public void restoreDoctor(String businessEmail, Long doctorId) {
        User business = lockBusiness(requireBusiness(businessEmail));
        requireActiveSubscription(business);
        User doctor = userRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Doctor not found."));
        if (doctor.getRole() != Role.DOCTOR || !business.getId().equals(doctor.getBusinessId())) {
            throw new IllegalArgumentException("Doctor not found.");
        }
        if (!doctor.isVerified()) {
            throw new IllegalArgumentException("Doctor access must be approved by the platform administrator.");
        }
        if (!doctor.isActive()) {
            requireAvailableSeat(business);
            doctor.setActive(true);
            userRepository.save(doctor);
        }
    }

    @Transactional
    public int importAppointments(String businessEmail, List<LegacyAppointmentImportRequest> requests) {
        User business = requireBusiness(businessEmail);
        requireActiveSubscription(business);
        if (requests == null || requests.isEmpty() || requests.size() > 500) {
            throw new IllegalArgumentException("An import must contain between 1 and 500 appointment records.");
        }

        Set<String> importedIds = new HashSet<>();
        int imported = 0;
        for (LegacyAppointmentImportRequest request : requests) {
            if (!importedIds.add(request.getLegacySlotId())) {
                throw new IllegalArgumentException("Duplicate legacy appointment ID in this import.");
            }
            SlotStatus status = parseAppointmentStatus(request.getStatus());
            User doctor = resolveAssignedDoctor(business, request.getDoctorEmail());

            AppointmentSlot slot = slotRepository
                    .findByBusinessIdAndLegacySlotId(business.getId(), request.getLegacySlotId())
                    .orElseGet(AppointmentSlot::new);
            slot.setBusinessId(business.getId());
            slot.setLegacySlotId(request.getLegacySlotId());
            slot.setDoctorUserId(doctor == null ? null : doctor.getId());
            slot.setServiceName(request.getServiceName().trim());
            slot.setSlotTime(request.getSlotTime());
            slot.setPrice(request.getPrice());
            slot.setBookedCustomerName(request.getPatientName().trim());
            slot.setStatus(status);
            slotRepository.save(slot);
            imported++;
        }
        return imported;
    }

    @Transactional(readOnly = true)
    public List<DoctorAppointmentResponse> getDoctorAppointments(String doctorEmail) {
        User doctor = userRepository.findByEmail(doctorEmail.toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new IllegalArgumentException("Doctor account not found."));
        if (doctor.getRole() != Role.DOCTOR || !doctor.isActive() || doctor.getBusinessId() == null) {
            throw new IllegalArgumentException("Doctor access is inactive.");
        }
        if (doctor.isForcePasswordChange()) {
            throw new IllegalArgumentException("Change your temporary password before accessing the Doctor Portal.");
        }
        User business = userRepository.findById(doctor.getBusinessId())
                .orElseThrow(() -> new IllegalArgumentException("Hospital account not found."));
        requireActiveSubscription(business);

        return slotRepository.findByBusinessIdAndDoctorUserIdOrderBySlotTimeAsc(
                        business.getId(), doctor.getId())
                .stream()
                .filter(slot -> slot.getStatus() == SlotStatus.BOOKED ||
                        slot.getStatus() == SlotStatus.PENDING_CONFIRMATION ||
                        slot.getStatus() == SlotStatus.COMPLETED)
                .map(slot -> DoctorAppointmentResponse.from(slot, business.getBusinessName()))
                .toList();
    }

    @Transactional
    public SubscriptionResponse updateSubscription(BusinessSubscriptionRequest request) {
        String email = request.getBusinessEmail().trim().toLowerCase(Locale.ROOT);
        User foundBusiness = userRepository.findByEmail(email)
                .filter(user -> user.getRole() == Role.BUSINESS)
                .orElseThrow(() -> new IllegalArgumentException("Hospital account not found."));
        User business = lockBusiness(foundBusiness);
        String plan = request.getPlan().trim().toUpperCase(Locale.ROOT);
        int seats = switch (plan) {
            case "STARTER" -> 1;
            case "PRO" -> 10;
            case "ENTERPRISE" -> -1;
            default -> throw new IllegalArgumentException("Choose a supported subscription plan.");
        };
        if (!demoMode.isEnabled() && request.isActive() && seats > 0) {
            long activeDoctors = userRepository.countByBusinessIdAndRoleAndActiveTrue(business.getId(), Role.DOCTOR);
            long pendingInvitations = invitationRepository.findByBusinessIdOrderByCreatedAtDesc(business.getId()).stream()
                    .filter(invitation -> invitation.getStatus() == InvitationStatus.PENDING ||
                            invitation.getStatus() == InvitationStatus.APPROVED)
                    .filter(invitation -> invitation.getExpiresAt().isAfter(LocalDateTime.now()))
                    .count();
            if (activeDoctors + pendingInvitations > seats) {
                throw new IllegalArgumentException("Revoke extra doctor access or pending invitations before assigning this plan.");
            }
        }
        business.setSubscriptionPlan(plan);
        business.setSubscriptionStatus(request.isActive() ? "ACTIVE" : "REVOKED");
        business.setSubscriptionDoctorSeats(request.isActive() ? seats : 0);
        userRepository.save(business);
        return SubscriptionResponse.builder()
                .businessEmail(business.getEmail())
                .plan(plan)
                .status(business.getSubscriptionStatus())
                .doctorSeats(business.getSubscriptionDoctorSeats())
                .build();
    }

    private User requireBusiness(String email) {
        User business = userRepository.findByEmail(email.toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new IllegalArgumentException("Hospital account not found."));
        if (business.getRole() != Role.BUSINESS || !business.isActive()) {
            throw new IllegalArgumentException("Hospital access is inactive.");
        }
        return business;
    }

    private User lockBusiness(User business) {
        return userRepository.findByIdForUpdate(business.getId())
                .filter(lockedBusiness -> lockedBusiness.getRole() == Role.BUSINESS && lockedBusiness.isActive())
                .orElseThrow(() -> new IllegalArgumentException("Hospital access is inactive."));
    }

    private void requireActiveSubscription(User business) {
        if (!demoMode.isEnabled() && !"ACTIVE".equalsIgnoreCase(business.getSubscriptionStatus())) {
            throw new IllegalArgumentException("An active hospital subscription is required.");
        }
    }

    private void requireAvailableSeat(User business) {
        if (demoMode.isEnabled()) {
            return;
        }
        int seatLimit = business.getSubscriptionDoctorSeats() == null ? 0 : business.getSubscriptionDoctorSeats();
        if (seatLimit == 0) {
            throw new IllegalArgumentException("The hospital subscription has no doctor seats.");
        }
        if (seatLimit < 0) {
            return;
        }
        long activeDoctors = userRepository.countByBusinessIdAndRoleAndActiveTrue(business.getId(), Role.DOCTOR);
        long pendingInvitations = invitationRepository.findByBusinessIdOrderByCreatedAtDesc(business.getId()).stream()
                .filter(invitation -> invitation.getStatus() == InvitationStatus.PENDING ||
                        invitation.getStatus() == InvitationStatus.APPROVED)
                .filter(invitation -> invitation.getExpiresAt().isAfter(LocalDateTime.now()))
                .count();
        if (activeDoctors + pendingInvitations >= seatLimit) {
            throw new IllegalArgumentException("The hospital has reached its doctor-seat limit.");
        }
    }

    private User resolveAssignedDoctor(User business, String doctorEmail) {
        if (doctorEmail == null || doctorEmail.isBlank()) {
            return null;
        }
        User doctor = userRepository.findByEmail(doctorEmail.trim().toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new IllegalArgumentException("An assigned doctor account was not found."));
        if (doctor.getRole() != Role.DOCTOR || !doctor.isActive() ||
                !business.getId().equals(doctor.getBusinessId())) {
            throw new IllegalArgumentException("Appointments can only be assigned to an active doctor from this hospital.");
        }
        return doctor;
    }

    private SlotStatus parseAppointmentStatus(String status) {
        return switch (status.trim().toUpperCase(Locale.ROOT)) {
            case "CONFIRMED", "BOOKED" -> SlotStatus.BOOKED;
            case "PENDING_CONFIRMATION" -> SlotStatus.PENDING_CONFIRMATION;
            case "COMPLETED" -> SlotStatus.COMPLETED;
            case "DECLINED" -> SlotStatus.DECLINED;
            case "CANCELLED" -> SlotStatus.CANCELLED;
            default -> throw new IllegalArgumentException("Unsupported appointment status: " + status);
        };
    }

    private String hashToken(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("Invitation token hashing is unavailable.", exception);
        }
    }
}
