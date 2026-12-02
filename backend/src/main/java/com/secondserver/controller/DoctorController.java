package com.secondserver.controller;

import com.secondserver.dto.DoctorAppointmentResponse;
import com.secondserver.service.DoctorPortalService;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/doctor")
@RequiredArgsConstructor
public class DoctorController {
    private final DoctorPortalService doctorPortalService;

    @GetMapping("/me/appointments")
    public List<DoctorAppointmentResponse> getMyAppointments(Authentication authentication) {
        return doctorPortalService.getDoctorAppointments(authentication.getName());
    }
}
