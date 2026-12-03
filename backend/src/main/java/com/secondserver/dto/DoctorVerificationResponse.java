package com.secondserver.dto;

import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class DoctorVerificationResponse {
    private Long invitationId;
    private Long doctorId;
    private String fullName;
    private String email;
    private String department;
    private String phone;
    private String licenseNumber;
    private Long businessId;
    private String hospitalName;
    private String status;
    private LocalDateTime createdAt;
}
