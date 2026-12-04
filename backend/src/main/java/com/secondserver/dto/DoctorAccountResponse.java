package com.secondserver.dto;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class DoctorAccountResponse {
    private Long id;
    private String fullName;
    private String email;
    private String department;
    private String businessName;
    private boolean active;
    private boolean forcePasswordChange;
}
