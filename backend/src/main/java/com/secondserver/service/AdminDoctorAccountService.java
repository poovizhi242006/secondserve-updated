package com.secondserver.service;

import com.secondserver.config.DemoMode;
import com.secondserver.dto.AdminBusinessOptionResponse;
import com.secondserver.dto.ChangePasswordRequest;
import com.secondserver.dto.DoctorAccountRequest;
import com.secondserver.dto.DoctorAccountResponse;
import com.secondserver.entity.InvitationStatus;
import com.secondserver.entity.Role;
import com.secondserver.entity.User;
import com.secondserver.repository.AppointmentSlotRepository;
import com.secondserver.repository.DoctorInvitationRepository;
import com.secondserver.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
public class AdminDoctorAccountService {
    private final UserRepository userRepository;
    private final AppointmentSlotRepository appointmentSlotRepository;
    private final DoctorInvitationRepository invitationRepository;
    private final PasswordEncoder passwordEncoder;
    private final DemoMode demoMode;

    public List<DoctorAccountResponse> listDoctorAccounts() {
        return userRepository.findByRoleOrderByFullNameAsc(Role.DOCTOR).stream()
                .map(this::toResponse)
                .toList();
    }

    public List<AdminBusinessOptionResponse> listAvailableHospitals() {
        return userRepository.findByRoleAndActiveTrueOrderByBusinessNameAsc(Role.BUSINESS).stream()
                .filter(this::hasAvailableDoctorSeat)
                .map(business -> AdminBusinessOptionResponse.builder()
                        .id(business.getId())
                        .businessName(business.getBusinessName())
                        .email(business.getEmail())
                        .build())
                .toList();
    }

    @Transactional
    public DoctorAccountResponse createDoctorAccount(DoctorAccountRequest request) {
        String email = request.getEmail().trim().toLowerCase(Locale.ROOT);
        if (userRepository.existsByEmail(email)) {
            throw new IllegalArgumentException("An account already exists for this email.");
        }
        User business = userRepository.findByIdForUpdate(request.getBusinessId())
                .filter(candidate -> candidate.getRole() == Role.BUSINESS && candidate.isActive())
                .orElseThrow(() -> new IllegalArgumentException("Choose an active hospital account."));
        if (!hasAvailableDoctorSeat(business)) {
            throw new IllegalArgumentException("This hospital has no available doctor seats.");
        }
        User doctor = userRepository.save(User.builder()
                .fullName(request.getFullName().trim())
                .email(email)
                .passwordHash(passwordEncoder.encode(request.getTemporaryPassword()))
                .role(Role.DOCTOR)
                .businessId(business.getId())
                .businessName(business.getBusinessName())
                .department(request.getDepartment() == null ? null : request.getDepartment().trim())
                .verified(true)
                .active(true)
                .forcePasswordChange(true)
                .build());
        return toResponse(doctor);
    }

    @Transactional
    public void removeDoctorAccount(Long doctorId) {
        User doctor = userRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Doctor account not found."));
        if (doctor.getRole() != Role.DOCTOR) {
            throw new IllegalArgumentException("Doctor account not found.");
        }
        doctor.setActive(false);
        userRepository.save(doctor);
    }

    @Transactional
    public void deleteDoctorAccount(Long doctorId) {
        User doctor = userRepository.findById(doctorId)
                .orElseThrow(() -> new IllegalArgumentException("Doctor account not found."));
        if (doctor.getRole() != Role.DOCTOR) {
            throw new IllegalArgumentException("Doctor account not found.");
        }
        if (appointmentSlotRepository.existsByDoctorUserId(doctorId) ||
                invitationRepository.existsByClaimedUserId(doctorId)) {
            throw new IllegalArgumentException(
                    "This account has linked appointment or invitation history. Remove access to prevent sign-in instead."
            );
        }
        userRepository.delete(doctor);
    }

    @Transactional
    public void changeOwnPassword(String email, ChangePasswordRequest request) {
        User doctor = userRepository.findByEmail(email)
                .orElseThrow(() -> new IllegalArgumentException("Doctor account not found."));
        if (doctor.getRole() != Role.DOCTOR || !doctor.isActive()) {
            throw new IllegalArgumentException("Doctor account not found.");
        }
        if (!passwordEncoder.matches(request.getOldPassword(), doctor.getPasswordHash())) {
            throw new IllegalArgumentException("The old password is incorrect.");
        }
        if (passwordEncoder.matches(request.getNewPassword(), doctor.getPasswordHash())) {
            throw new IllegalArgumentException("The new password must be different from the old password.");
        }
        doctor.setPasswordHash(passwordEncoder.encode(request.getNewPassword()));
        doctor.setForcePasswordChange(false);
        userRepository.save(doctor);
    }

    private DoctorAccountResponse toResponse(User doctor) {
        return DoctorAccountResponse.builder()
                .id(doctor.getId())
                .fullName(doctor.getFullName())
                .email(doctor.getEmail())
                .department(doctor.getDepartment())
                .businessName(doctor.getBusinessName())
                .active(doctor.isActive())
                .forcePasswordChange(doctor.isForcePasswordChange())
                .build();
    }

    private boolean hasAvailableDoctorSeat(User business) {
        if (demoMode.isEnabled()) {
            return true;
        }
        if (!"ACTIVE".equalsIgnoreCase(business.getSubscriptionStatus())) {
            return false;
        }
        int seatLimit = business.getSubscriptionDoctorSeats() == null
                ? 0
                : business.getSubscriptionDoctorSeats();
        if (seatLimit < 0) {
            return true;
        }
        if (seatLimit == 0) {
            return false;
        }
        long activeDoctors = userRepository.countByBusinessIdAndRoleAndActiveTrue(
                business.getId(), Role.DOCTOR);
        long pendingInvitations = invitationRepository
                .findByBusinessIdOrderByCreatedAtDesc(business.getId()).stream()
                .filter(invitation -> invitation.getStatus() == InvitationStatus.PENDING ||
                        invitation.getStatus() == InvitationStatus.APPROVED)
                .filter(invitation -> invitation.getExpiresAt() != null &&
                        invitation.getExpiresAt().isAfter(LocalDateTime.now()))
                .count();
        return activeDoctors + pendingInvitations < seatLimit;
    }
}
