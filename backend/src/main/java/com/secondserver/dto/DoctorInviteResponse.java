package com.secondserver.dto;

import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class DoctorInviteResponse {
    private Long id;
    private String fullName;
    private String email;
    private String department;
    private String phone;
    private String licenseNumber;
    private String status;
    private String activationToken;
    private LocalDateTime expiresAt;
}
