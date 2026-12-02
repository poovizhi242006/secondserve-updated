package com.secondserver.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "appointment_slots", indexes = @Index(
        name = "uk_appointment_business_legacy",
        columnList = "business_id, legacy_slot_id",
        unique = true
))
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class AppointmentSlot {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "business_id")
    private Long businessId;

    @Column(name = "doctor_user_id")
    private Long doctorUserId;

    @Column(name = "legacy_slot_id")
    private String legacySlotId;
    private String serviceName;
    private Double price;
    private LocalDateTime slotTime;

    @Enumerated(EnumType.STRING)
    private SlotStatus status;

    private Long bookedCustomerId;
    private String bookedCustomerName;
    private Long offeredCustomerId;
    private LocalDateTime offerExpiresAt;

    @Version
    private Long version;
}