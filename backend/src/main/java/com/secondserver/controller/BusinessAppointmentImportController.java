package com.secondserver.controller;

import com.secondserver.dto.LegacyAppointmentImportRequest;
import com.secondserver.service.DoctorPortalService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/business/appointments")
@RequiredArgsConstructor
public class BusinessAppointmentImportController {
    private final DoctorPortalService doctorPortalService;

    @PostMapping("/import")
    public Map<String, Integer> importAppointments(
            Authentication authentication,
            @RequestBody List<@Valid LegacyAppointmentImportRequest> requests) {
        return Map.of("imported", doctorPortalService.importAppointments(authentication.getName(), requests));
    }
}
