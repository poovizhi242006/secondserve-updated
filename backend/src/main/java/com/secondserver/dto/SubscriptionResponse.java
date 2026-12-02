package com.secondserver.dto;

import lombok.Builder;
import lombok.Data;

@Data
@Builder
public class SubscriptionResponse {
    private String businessEmail;
    private String plan;
    private String status;
    private Integer doctorSeats;
}
