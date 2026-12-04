package com.secondserver.repository;

import com.secondserver.entity.User;
import com.secondserver.entity.Role;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.List;

public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByEmail(String email);
    boolean existsByEmail(String email);
    List<User> findByBusinessIdAndRoleOrderByFullNameAsc(Long businessId, Role role);
    List<User> findByRoleOrderByFullNameAsc(Role role);
    List<User> findByRoleAndActiveTrueOrderByBusinessNameAsc(Role role);
    long countByBusinessIdAndRoleAndActiveTrue(Long businessId, Role role);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select user from User user where user.id = :id")
    Optional<User> findByIdForUpdate(@Param("id") Long id);
}