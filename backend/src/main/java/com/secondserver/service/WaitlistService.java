package com.secondserver.service;

import com.secondserver.entity.User;
import com.secondserver.entity.WaitlistEntry;
import com.secondserver.entity.Role;
import com.secondserver.repository.UserRepository;
import com.secondserver.repository.WaitlistRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class WaitlistService {

    private final WaitlistRepository waitlistRepository;
    private final UserRepository userRepository;

    public WaitlistEntry joinWaitlist(String customerEmail, Long businessId, String desiredService) {
        User customer = userRepository.findByEmail(customerEmail)
                .orElseThrow(() -> new IllegalArgumentException("Customer not found."));
        User business = userRepository.findById(businessId)
                .orElseThrow(() -> new IllegalArgumentException("Hospital not found."));
        if (customer.getRole() != Role.CUSTOMER || !customer.isActive() ||
                business.getRole() != Role.BUSINESS || !business.isActive()) {
            throw new IllegalArgumentException("An active customer and hospital account are required.");
        }

        WaitlistEntry entry = WaitlistEntry.builder()
                .businessId(business.getId())
                .customerId(customer.getId())
                .customerName(customer.getFullName())
                .desiredService(desiredService)
                .priorityScore(10)
                .active(true)
                .joinedAt(LocalDateTime.now())
                .build();

        return waitlistRepository.save(entry);
    }

    public List<WaitlistEntry> getBusinessWaitlist(Long businessId, String businessEmail) {
        User business = userRepository.findByEmail(businessEmail)
                .orElseThrow(() -> new IllegalArgumentException("Hospital account not found."));
        if (business.getRole() != Role.BUSINESS || !business.getId().equals(businessId)) {
            throw new IllegalArgumentException("Hospital waitlist was not found.");
        }
        return waitlistRepository.findByBusinessIdAndActiveTrueOrderByPriorityScoreDescJoinedAtAsc(businessId);
    }

    public List<WaitlistEntry> getCustomerWaitlists(String customerEmail) {
        User customer = userRepository.findByEmail(customerEmail)
                .orElseThrow(() -> new IllegalArgumentException("Customer not found."));
        if (customer.getRole() != Role.CUSTOMER || !customer.isActive()) {
            throw new IllegalArgumentException("An active customer account is required.");
        }
        return waitlistRepository.findAll().stream()
                .filter(entry -> entry.isActive() && customer.getId().equals(entry.getCustomerId()))
                .toList();
    }
}