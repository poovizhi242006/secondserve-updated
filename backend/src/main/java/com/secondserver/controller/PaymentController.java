package com.secondserver.controller;

import com.secondserver.dto.CreatePaymentOrderRequest;
import com.secondserver.dto.VerifyPaymentRequest;
import com.secondserver.service.RazorpayPaymentService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/payments")
@RequiredArgsConstructor
public class PaymentController {

    private final RazorpayPaymentService paymentService;

    @PostMapping("/orders")
    public Map<String, Object> createOrder(
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @Valid @RequestBody CreatePaymentOrderRequest request) {
        return paymentService.createOrder(authorization, request);
    }

    @PostMapping("/verify")
    public Map<String, Object> verifyPayment(
            @RequestHeader(value = "Authorization", required = false) String authorization,
            @Valid @RequestBody VerifyPaymentRequest request) {
        return paymentService.verifyPayment(authorization, request);
    }
}
