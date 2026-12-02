package com.secondserver.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class BusinessSubscriptionRequest {
    @NotBlank
    @Email
    private String businessEmail;

    @NotBlank
    private String plan;

    private boolean active;
}
