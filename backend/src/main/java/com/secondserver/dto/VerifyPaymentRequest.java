package com.secondserver.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;

public record VerifyPaymentRequest(
        @Positive long bookingId,
        @NotBlank @Pattern(regexp = "^order_[A-Za-z0-9]+$") String razorpayOrderId,
        @NotBlank @Pattern(regexp = "^pay_[A-Za-z0-9]+$") String razorpayPaymentId,
        @NotBlank @Pattern(regexp = "^[A-Fa-f0-9]{64}$") String razorpaySignature
) {
}
