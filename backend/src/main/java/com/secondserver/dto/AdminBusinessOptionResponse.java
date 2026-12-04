package com.secondserver.dto;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class AdminBusinessOptionResponse {
    private Long id;
    private String businessName;
    private String email;
}
