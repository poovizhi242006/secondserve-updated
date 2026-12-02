package com.secondserver.controller;

import com.secondserver.dto.BusinessSubscriptionRequest;
import com.secondserver.dto.SubscriptionResponse;
import com.secondserver.service.DoctorPortalService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/subscriptions")
@RequiredArgsConstructor
public class AdminSubscriptionController {
    private final DoctorPortalService doctorPortalService;

    @PutMapping
    public SubscriptionResponse updateSubscription(@Valid @RequestBody BusinessSubscriptionRequest request) {
        return doctorPortalService.updateSubscription(request);
    }
}
