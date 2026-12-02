package com.secondserver.repository;

import com.secondserver.entity.WaitlistEntry;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface WaitlistRepository extends JpaRepository<WaitlistEntry, Long> {
    List<WaitlistEntry> findByBusinessIdAndActiveTrueOrderByPriorityScoreDescJoinedAtAsc(Long businessId);
}