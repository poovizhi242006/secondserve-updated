package com.secondserver.controller;

import com.secondserver.dto.DoctorAppointmentResponse;
import com.secondserver.dto.ChangePasswordRequest;
import com.secondserver.service.DoctorPortalService;
import com.secondserver.service.AdminDoctorAccountService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/doctor")
@RequiredArgsConstructor
public class DoctorController {
    private final DoctorPortalService doctorPortalService;
    private final AdminDoctorAccountService adminDoctorAccountService;

    @GetMapping("/me/appointments")
    public List<DoctorAppointmentResponse> getMyAppointments(Authentication authentication) {
        return doctorPortalService.getDoctorAppointments(authentication.getName());
    }

    @PostMapping("/change-password")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    public void changePassword(Authentication authentication, @Valid @RequestBody ChangePasswordRequest request) {
        adminDoctorAccountService.changeOwnPassword(authentication.getName(), request);
    }
}
