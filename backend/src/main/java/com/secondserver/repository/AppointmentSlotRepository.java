package com.secondserver.repository;

import com.secondserver.entity.AppointmentSlot;
import com.secondserver.entity.SlotStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface AppointmentSlotRepository extends JpaRepository<AppointmentSlot, Long> {
    List<AppointmentSlot> findByBusinessIdOrderBySlotTimeAsc(Long businessId);
    List<AppointmentSlot> findByBusinessIdAndDoctorUserIdOrderBySlotTimeAsc(Long businessId, Long doctorUserId);
    boolean existsByDoctorUserId(Long doctorUserId);
    Optional<AppointmentSlot> findByBusinessIdAndLegacySlotId(Long businessId, String legacySlotId);
    List<AppointmentSlot> findByOfferedCustomerIdAndStatus(Long customerId, SlotStatus status);
    List<AppointmentSlot> findByStatusAndOfferExpiresAtBefore(SlotStatus status, LocalDateTime now);
}