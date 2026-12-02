package com.secondserver.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.Email;
import lombok.Data;

import java.time.LocalDateTime;

@Data
public class LegacyAppointmentImportRequest {
    @NotBlank
    @Size(max = 100)
    private String legacySlotId;

    @NotBlank
    @Size(max = 200)
    private String serviceName;

    @NotNull
    private LocalDateTime slotTime;

    private Double price;

    @NotBlank
    @Size(max = 100)
    private String patientName;

    @NotBlank
    private String status;

    @Email
    private String doctorEmail;
}
