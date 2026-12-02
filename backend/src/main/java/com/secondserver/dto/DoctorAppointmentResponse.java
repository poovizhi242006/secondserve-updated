package com.secondserver.dto;

import com.secondserver.entity.AppointmentSlot;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class DoctorAppointmentResponse {
    private Long id;
    private String serviceName;
    private LocalDateTime slotTime;
    private String status;
    private String patientName;
    private String hospitalName;

    public static DoctorAppointmentResponse from(AppointmentSlot slot, String hospitalName) {
        return DoctorAppointmentResponse.builder()
                .id(slot.getId())
                .serviceName(slot.getServiceName())
                .slotTime(slot.getSlotTime())
                .status(slot.getStatus().name())
                .patientName(slot.getBookedCustomerName())
                .hospitalName(hospitalName)
                .build();
    }
}
