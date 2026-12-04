package com.secondserver.controller;

import com.secondserver.dto.DoctorVerificationResponse;
import com.secondserver.dto.AdminBusinessOptionResponse;
import com.secondserver.dto.DoctorAccountRequest;
import com.secondserver.dto.DoctorAccountResponse;
import com.secondserver.service.DoctorPortalService;
import com.secondserver.service.AdminDoctorAccountService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/doctor-verifications")
@RequiredArgsConstructor
public class AdminDoctorVerificationController {
    private final DoctorPortalService doctorPortalService;
    private final AdminDoctorAccountService doctorAccountService;

    @GetMapping("/accounts")
    public List<DoctorAccountResponse> getDoctorAccounts() {
        return doctorAccountService.listDoctorAccounts();
    }

    @GetMapping("/hospitals")
    public List<AdminBusinessOptionResponse> getAvailableHospitals() {
        return doctorAccountService.listAvailableHospitals();
    }

    @PostMapping("/accounts")
    @ResponseStatus(HttpStatus.CREATED)
    public DoctorAccountResponse createDoctorAccount(@Valid @RequestBody DoctorAccountRequest request) {
        return doctorAccountService.createDoctorAccount(request);
    }

    @DeleteMapping("/accounts/{doctorId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeDoctorAccount(@PathVariable Long doctorId) {
        doctorAccountService.removeDoctorAccount(doctorId);
    }

    @DeleteMapping("/accounts/{doctorId}/permanent")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteDoctorAccount(@PathVariable Long doctorId) {
        doctorAccountService.deleteDoctorAccount(doctorId);
    }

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
