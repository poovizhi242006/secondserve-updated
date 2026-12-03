package com.secondserver.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class DoctorInviteRequest {
    @NotBlank
    @Size(max = 100)
    private String fullName;

    @NotBlank
    @Email
    @Size(max = 254)
    private String email;

    @NotBlank
    @Size(max = 100)
    private String department;

    @Size(max = 30)
    @Pattern(regexp = "\\+?[0-9() .-]{7,30}")
    private String phone;

    @Size(max = 100)
    private String licenseNumber;
}
