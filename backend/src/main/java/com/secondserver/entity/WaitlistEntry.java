package com.secondserver.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "waitlist_entries")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class WaitlistEntry {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Long businessId;
    private Long customerId;
    private String customerName;
    private String desiredService;
    private int priorityScore;
    private boolean active;
    private LocalDateTime joinedAt;
}