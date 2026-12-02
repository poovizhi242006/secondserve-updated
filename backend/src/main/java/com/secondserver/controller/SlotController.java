package com.secondserver.controller;

import com.secondserver.dto.SlotRequest;
import com.secondserver.entity.AppointmentSlot;
import com.secondserver.service.SlotService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/slots")
@RequiredArgsConstructor
public class SlotController {
    private final SlotService slotService;

    @GetMapping("/available")
    public List<AppointmentSlot> getAvailableSlots() {
        return slotService.getAvailableSlots();
    }

    @PostMapping("/business")
    @ResponseStatus(HttpStatus.CREATED)
    public AppointmentSlot createSlot(
            Authentication authentication,
            @Valid @RequestBody SlotRequest request) {
        return slotService.createSlot(authentication.getName(), request);
    }

    @GetMapping("/business/{businessId}")
    public List<AppointmentSlot> getBusinessSlots(
            Authentication authentication,
            @PathVariable Long businessId) {
        return slotService.getSlotsByBusiness(businessId, authentication.getName());
    }

    @PostMapping("/{slotId}/claim")
    public AppointmentSlot claimSlot(
            Authentication authentication,
            @PathVariable Long slotId) {
        return slotService.claimSlot(slotId, authentication.getName());
    }

    @DeleteMapping("/business/{slotId}")
    public AppointmentSlot cancelSlot(
            Authentication authentication,
            @PathVariable Long slotId) {
        return slotService.cancelSlot(slotId, authentication.getName());
    }
}
