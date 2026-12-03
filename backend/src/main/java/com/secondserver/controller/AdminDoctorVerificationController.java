package com.secondserver.controller;

import com.secondserver.dto.DoctorVerificationResponse;
import com.secondserver.service.DoctorPortalService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/doctor-verifications")
@RequiredArgsConstructor
public class AdminDoctorVerificationController {
    private final DoctorPortalService doctorPortalService;

    @GetMapping
    public List<DoctorVerificationResponse> getPending() {
        return doctorPortalService.getPendingDoctorVerifications();
    }

    @PostMapping("/{invitationId}/approve")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void approve(@PathVariable Long invitationId) {
        doctorPortalService.approveDoctor(invitationId);
    }

    @PostMapping("/{invitationId}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reject(@PathVariable Long invitationId) {
        doctorPortalService.rejectDoctor(invitationId);
    }
}
