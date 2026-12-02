package com.secondserver.controller;

import com.secondserver.dto.AuthResponse;
import com.secondserver.dto.DoctorActivationRequest;
import com.secondserver.dto.LoginRequest;
import com.secondserver.dto.RegisterRequest;
import com.secondserver.service.AuthService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {
    private final AuthService authService;

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse register(@Valid @RequestBody RegisterRequest request) {
        return authService.register(request);
    }

    @PostMapping("/login")
    public AuthResponse login(@Valid @RequestBody LoginRequest request) {
        return authService.login(request);
    }

    @PostMapping("/doctor/activate")
    @ResponseStatus(HttpStatus.CREATED)
    public AuthResponse activateDoctor(@Valid @RequestBody DoctorActivationRequest request) {
        return authService.activateDoctor(request);
    }
}
