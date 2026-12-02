package com.secondserver.controller;

import com.secondserver.dto.DoctorInviteRequest;
import com.secondserver.dto.DoctorInviteResponse;
import com.secondserver.dto.DoctorTeamMemberResponse;
import com.secondserver.service.DoctorPortalService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/business/team")
@RequiredArgsConstructor
public class BusinessTeamController {
    private final DoctorPortalService doctorPortalService;

    @GetMapping
    public List<DoctorTeamMemberResponse> getTeam(Authentication authentication) {
        return doctorPortalService.getTeam(authentication.getName());
    }

    @PostMapping("/invitations")
    @ResponseStatus(HttpStatus.CREATED)
    public DoctorInviteResponse inviteDoctor(
            Authentication authentication,
            @Valid @RequestBody DoctorInviteRequest request) {
        return doctorPortalService.inviteDoctor(authentication.getName(), request);
    }

    @PostMapping("/invitations/{id}/link")
    public DoctorInviteResponse regenerateInvitationLink(
            Authentication authentication,
            @PathVariable Long id) {
        return doctorPortalService.regenerateInvitationLink(authentication.getName(), id);
    }

    @DeleteMapping("/{kind}/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeMember(
            Authentication authentication,
            @PathVariable String kind,
            @PathVariable Long id) {
        doctorPortalService.revokeMember(authentication.getName(), kind, id);
    }

    @PostMapping("/doctors/{id}/restore")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void restoreDoctor(Authentication authentication, @PathVariable Long id) {
        doctorPortalService.restoreDoctor(authentication.getName(), id);
    }
}
