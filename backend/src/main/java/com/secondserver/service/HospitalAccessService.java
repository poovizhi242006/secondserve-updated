package com.secondserver.service;

import com.secondserver.entity.Role;
import com.secondserver.entity.User;
import com.secondserver.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.Locale;

@Service
@RequiredArgsConstructor
public class HospitalAccessService {
    private final UserRepository userRepository;

    public User requireHospital(String email) {
        User user = userRepository.findByEmail(email.toLowerCase(Locale.ROOT))
                .orElseThrow(() -> new IllegalArgumentException("Hospital account not found."));
        if (!user.isActive()) {
            throw new IllegalArgumentException("Hospital access is inactive.");
        }
        if (user.getRole() == Role.BUSINESS) return user;
        if (user.getRole() != Role.DOCTOR || user.getBusinessId() == null) {
            throw new IllegalArgumentException("Hospital access is inactive.");
        }

        return userRepository.findById(user.getBusinessId())
                .filter(hospital -> hospital.getRole() == Role.BUSINESS && hospital.isActive())
                .orElseThrow(() -> new IllegalArgumentException("Hospital access is inactive."));
    }
}
