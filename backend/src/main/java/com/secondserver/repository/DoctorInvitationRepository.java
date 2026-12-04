package com.secondserver.repository;

import com.secondserver.entity.DoctorInvitation;
import com.secondserver.entity.InvitationStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface DoctorInvitationRepository extends JpaRepository<DoctorInvitation, Long> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select invitation from DoctorInvitation invitation " +
            "where invitation.tokenHash = :tokenHash and invitation.status = :status " +
            "and invitation.expiresAt > :now")
    Optional<DoctorInvitation> findClaimableInvitation(
            @Param("tokenHash") String tokenHash,
            @Param("status") InvitationStatus status,
            @Param("now") LocalDateTime now
    );

    List<DoctorInvitation> findByBusinessIdOrderByCreatedAtDesc(Long businessId);
    List<DoctorInvitation> findByStatusOrderByCreatedAtDesc(InvitationStatus status);
    boolean existsByClaimedUserId(Long claimedUserId);
    boolean existsByBusinessIdAndEmailIgnoreCaseAndStatus(Long businessId, String email, InvitationStatus status);
    boolean existsByBusinessIdAndEmailIgnoreCaseAndStatusIn(
            Long businessId, String email, List<InvitationStatus> statuses
    );
}
