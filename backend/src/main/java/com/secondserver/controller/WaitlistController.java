package com.secondserver.controller;

import com.secondserver.entity.WaitlistEntry;
import com.secondserver.service.WaitlistService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/waitlist")
@RequiredArgsConstructor
public class WaitlistController {

    private final WaitlistService waitlistService;

    @PostMapping("/join/{businessId}")
    public ResponseEntity<WaitlistEntry> joinWaitlist(
            @PathVariable Long businessId,
            @RequestBody(required = false) Map<String, String> body,
            Authentication authentication) {
        String desiredService = (body != null) ? body.get("desiredService") : null;
        return ResponseEntity.ok(
                waitlistService.joinWaitlist(authentication.getName(), businessId, desiredService)
        );
    }

    @GetMapping("/business/{businessId}")
    public ResponseEntity<List<WaitlistEntry>> getBusinessWaitlist(
            @PathVariable Long businessId,
            Authentication authentication) {
        return ResponseEntity.ok(waitlistService.getBusinessWaitlist(businessId, authentication.getName()));
    }

    @GetMapping("/my")
    public ResponseEntity<List<WaitlistEntry>> getMyWaitlists(Authentication authentication) {
        return ResponseEntity.ok(waitlistService.getCustomerWaitlists(authentication.getName()));
    }
}