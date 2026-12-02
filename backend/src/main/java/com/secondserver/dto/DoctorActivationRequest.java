package com.secondserver.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class DoctorActivationRequest {
    @NotBlank
    private String invitationToken;

    @NotBlank
    @Size(min = 8, max = 128)
    private String password;
}
