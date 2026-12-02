package com.secondserver.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.auth.oauth2.GoogleCredentials;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseToken;
import com.google.firebase.cloud.FirestoreClient;
import com.google.cloud.firestore.DocumentReference;
import com.google.cloud.firestore.DocumentSnapshot;
import com.google.cloud.firestore.Firestore;
import com.secondserver.dto.CreatePaymentOrderRequest;
import com.secondserver.dto.VerifyPaymentRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutionException;

@Service
public class RazorpayPaymentService {

    private static final String STATE_COLLECTION = "secondserve_state";
    private static final String STATE_DOCUMENT = "live_db";
    private static final String RAZORPAY_API = "https://api.razorpay.com/v1";

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Value("${razorpay.key-id:}")
    private String keyId;

    @Value("${razorpay.key-secret:}")
    private String keySecret;

    @Value("${firebase.project-id:}")
    private String firebaseProjectId;

    public Map<String, Object> createOrder(String authorization, CreatePaymentOrderRequest request) {
        requireGatewayConfiguration();
        FirebaseToken token = authenticate(authorization);
        Map<String, Object> state = readState();
        Map<String, Object> customer = findCustomer(state, token);
        Map<String, Object> booking = findBooking(state, request.bookingId());
        requireBookingAccess(booking, customer);

        if (!"CONFIRMED".equals(booking.get("status")) || booking.get("payment") != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This appointment is not available for payment.");
        }

        Map<String, Object> service = findById(state, "services", booking.get("serviceId"));
        if (numberValue(service.get("businessId")) != numberValue(booking.get("businessId"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Appointment treatment does not match the provider.");
        }
        long amountPaise = toPaise(service.get("price"));
        if (amountPaise <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This appointment has no payable service fee.");
        }

        Map<String, String> patientDetails = patientDetails(request);
        Object existingOrderId = booking.get("razorpayOrderId");
        String receipt;
        String orderId;
        if (existingOrderId instanceof String savedOrderId && !savedOrderId.isBlank()) {
            if (numberValue(booking.get("razorpayAmountPaise")) != amountPaise) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "The appointment fee changed. Contact the clinic before retrying.");
            }
            orderId = savedOrderId;
            Object savedReceipt = booking.get("razorpayOrderReceipt");
            receipt = savedReceipt == null ? "SS-" + request.bookingId() + "-" + orderId : String.valueOf(savedReceipt);
        } else {
            receipt = "SS-" + request.bookingId() + "-" + System.currentTimeMillis();
            Map<String, Object> orderRequest = Map.of(
                    "amount", amountPaise,
                    "currency", "INR",
                    "receipt", receipt,
                    "notes", Map.of(
                            "bookingId", String.valueOf(request.bookingId()),
                            "customerUid", token.getUid(),
                            "customerEmail", token.getEmail()
                    )
            );
            Map<String, Object> order = razorpayRequest("POST", "/orders", orderRequest);
            orderId = requiredString(order, "id");
        }

        Map<String, Object> orderDetails = new HashMap<>();
        orderDetails.put("razorpayOrderId", orderId);
        orderDetails.put("razorpayAmountPaise", amountPaise);
        orderDetails.put("razorpayOrderReceipt", receipt);
        orderDetails.put("patientDetails", patientDetails);
        Map<String, Object> business = findById(state, "businesses", booking.get("businessId"));
        Map<String, Object> slot = findById(state, "slots", booking.get("slotId"));
        orderDetails.put("paymentTreatmentDetails", Map.of(
                "providerName", String.valueOf(business.getOrDefault("name", "Clinic")),
                "serviceName", String.valueOf(service.getOrDefault("name", "Appointment")),
                "durationMinutes", numberValue(service.get("durationMinutes")),
                "appointmentDate", String.valueOf(slot.getOrDefault("slotDate", "")),
                "startTime", String.valueOf(slot.getOrDefault("startTime", "")),
                "endTime", String.valueOf(slot.getOrDefault("endTime", ""))
        ));
        persistBookingFields(request.bookingId(), customer.get("id"), orderDetails, false);

        return Map.of(
                "keyId", keyId,
                "orderId", orderId,
                "amountPaise", amountPaise,
                "currency", "INR",
                "receipt", String.valueOf(orderDetails.get("razorpayOrderReceipt"))
        );
    }

    public Map<String, Object> verifyPayment(String authorization, VerifyPaymentRequest request) {
        requireGatewayConfiguration();
        FirebaseToken token = authenticate(authorization);
        Map<String, Object> state = readState();
        Map<String, Object> customer = findCustomer(state, token);
        Map<String, Object> booking = findBooking(state, request.bookingId());
        requireBookingAccess(booking, customer);

        Object existingPayment = booking.get("payment");
        if (existingPayment instanceof Map<?, ?> payment &&
                request.razorpayPaymentId().equals(payment.get("razorpayPaymentId"))) {
            return Map.of("payment", payment, "patientDetails", booking.get("patientDetails"));
        }
        if (existingPayment != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This appointment already has a recorded payment.");
        }
        if (!request.razorpayOrderId().equals(booking.get("razorpayOrderId"))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The payment order does not match this appointment.");
        }

        verifySignature(request.razorpayOrderId(), request.razorpayPaymentId(), request.razorpaySignature());
        Map<String, Object> gatewayPayment = razorpayRequest(
                "GET",
                "/payments/" + request.razorpayPaymentId(),
                null
        );
        long expectedAmountPaise = numberValue(booking.get("razorpayAmountPaise"));
        if (!request.razorpayOrderId().equals(gatewayPayment.get("order_id")) ||
                !"captured".equals(gatewayPayment.get("status")) ||
                numberValue(gatewayPayment.get("amount")) != expectedAmountPaise ||
                !"INR".equals(gatewayPayment.get("currency"))) {
            throw new ResponseStatusException(HttpStatus.PAYMENT_REQUIRED, "Razorpay has not confirmed this payment as captured.");
        }

        Map<String, Object> service = findById(state, "services", booking.get("serviceId"));
        if (numberValue(service.get("businessId")) != numberValue(booking.get("businessId"))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Appointment treatment does not match the provider.");
        }
        if (toPaise(service.get("price")) != expectedAmountPaise) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The appointment fee changed. Contact the clinic before retrying.");
        }

        Instant paidAt = Instant.now();
        Map<String, Object> payment = new HashMap<>();
        payment.put("receiptId", "SS-RZP-" + request.razorpayPaymentId());
        payment.put("razorpayOrderId", request.razorpayOrderId());
        payment.put("razorpayPaymentId", request.razorpayPaymentId());
        payment.put("amount", BigDecimal.valueOf(expectedAmountPaise, 2).doubleValue());
        payment.put("currency", "INR");
        payment.put("method", "RAZORPAY");
        payment.put("status", "CUSTOMER_CONFIRMED");
        payment.put("verified", true);
        payment.put("refundStatus", "NONE");
        payment.put("customerConfirmedAt", paidAt.toString());
        payment.put("patientDetails", booking.get("patientDetails"));
        payment.put("treatmentDetails", booking.get("paymentTreatmentDetails"));

        Map<String, Object> bookingFields = new HashMap<>();
        bookingFields.put("payment", payment);
        bookingFields.put("razorpayOrderId", request.razorpayOrderId());
        persistBookingFields(request.bookingId(), customer.get("id"), bookingFields, true);

        return Map.of("payment", payment, "patientDetails", booking.get("patientDetails"));
    }

    private Map<String, String> patientDetails(CreatePaymentOrderRequest request) {
        Map<String, String> details = new HashMap<>();
        details.put("fullName", request.fullName().trim());
        details.put("email", request.email().trim().toLowerCase(Locale.ROOT));
        details.put("phone", request.phone().trim());
        return details;
    }

    private FirebaseToken authenticate(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in again before making a payment.");
        }
        try {
            return FirebaseAuth.getInstance(firebaseApp()).verifyIdToken(authorization.substring(7));
        } catch (IOException | FirebaseAuthException | IllegalStateException error) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Your secure sign-in could not be verified.", error);
        }
    }

    private FirebaseApp firebaseApp() throws IOException {
        if (!FirebaseApp.getApps().isEmpty()) return FirebaseApp.getInstance();
        if (firebaseProjectId.isBlank()) {
            throw new IllegalStateException("Firebase project is not configured.");
        }
        FirebaseOptions options = FirebaseOptions.builder()
                .setCredentials(GoogleCredentials.getApplicationDefault())
                .setProjectId(firebaseProjectId)
                .build();
        return FirebaseApp.initializeApp(options);
    }

    private void requireGatewayConfiguration() {
        if (keyId.isBlank() || keySecret.isBlank()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Razorpay is not configured on the server.");
        }
    }

    private Map<String, Object> readState() {
        try {
            DocumentSnapshot snapshot = firestore().collection(STATE_COLLECTION).document(STATE_DOCUMENT).get().get();
            if (!snapshot.exists() || snapshot.getData() == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, "SecondServe account data was not found.");
            }
            return snapshot.getData();
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Could not read appointment data.", error);
        } catch (ExecutionException | IOException | IllegalStateException error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Could not securely read appointment data.", error);
        }
    }

    private Firestore firestore() throws IOException {
        return FirestoreClient.getFirestore(firebaseApp());
    }

    private Map<String, Object> findCustomer(Map<String, Object> state, FirebaseToken token) {
        String email = token.getEmail();
        if (email == null || email.isBlank()) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Your account has no verified email address.");
        }
        return listOfMaps(state.get("users")).stream()
                .filter(user -> email.equalsIgnoreCase(String.valueOf(user.get("email"))) &&
                        "CUSTOMER".equals(user.get("role")))
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Only customer accounts can pay for appointments."));
    }

    private Map<String, Object> findBooking(Map<String, Object> state, long bookingId) {
        return listOfMaps(state.get("bookings")).stream()
                .filter(booking -> numberValue(booking.get("id")) == bookingId)
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Appointment was not found."));
    }

    private Map<String, Object> findById(Map<String, Object> state, String collection, Object id) {
        return listOfMaps(state.get(collection)).stream()
                .filter(item -> numberValue(item.get("id")) == numberValue(id))
                .findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Appointment details were not found."));
    }

    private void requireBookingAccess(Map<String, Object> booking, Map<String, Object> customer) {
        if (numberValue(booking.get("customerId")) != numberValue(customer.get("id"))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This appointment does not belong to your account.");
        }
    }

    private void persistBookingFields(
            long bookingId,
            Object customerId,
            Map<String, Object> fields,
            boolean requireExistingOrder) {
        DocumentReference reference;
        try {
            reference = firestore().collection(STATE_COLLECTION).document(STATE_DOCUMENT);
            firestore().runTransaction(transaction -> {
                DocumentSnapshot snapshot = transaction.get(reference).get();
                Map<String, Object> state = snapshot.getData();
                if (state == null) throw new IllegalStateException("SecondServe account data was not found.");

                List<Map<String, Object>> bookings = new ArrayList<>();
                boolean found = false;
                for (Map<String, Object> original : listOfMaps(state.get("bookings"))) {
                    Map<String, Object> booking = new HashMap<>(original);
                    if (numberValue(booking.get("id")) == bookingId) {
                        if (numberValue(booking.get("customerId")) != numberValue(customerId)) {
                            throw new IllegalStateException("Appointment owner changed.");
                        }
                        if (!requireExistingOrder &&
                                (!"CONFIRMED".equals(booking.get("status")) || booking.get("payment") != null)) {
                            throw new IllegalStateException("Appointment is no longer available for payment.");
                        }
                        if (!requireExistingOrder && booking.get("razorpayOrderId") != null &&
                                !booking.get("razorpayOrderId").equals(fields.get("razorpayOrderId"))) {
                            throw new IllegalStateException("Another payment order is already being prepared.");
                        }
                        if (requireExistingOrder && !fields.get("razorpayOrderId").equals(booking.get("razorpayOrderId"))) {
                            throw new IllegalStateException("Payment order no longer matches the appointment.");
                        }
                        if (requireExistingOrder && booking.get("payment") != null) {
                            Object currentPayment = booking.get("payment");
                            if (currentPayment instanceof Map<?, ?> payment &&
                                    fields.get("payment") instanceof Map<?, ?> newPayment &&
                                    newPayment.get("razorpayPaymentId").equals(payment.get("razorpayPaymentId"))) {
                                return null;
                            }
                            throw new IllegalStateException("Appointment payment was already recorded.");
                        }
                        booking.putAll(fields);
                        found = true;
                    }
                    bookings.add(booking);
                }
                if (!found) throw new IllegalStateException("Appointment was not found.");
                transaction.update(reference, "bookings", bookings);
                return null;
            }).get();
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Could not save payment details.", error);
        } catch (ExecutionException | IOException | IllegalStateException error) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Could not safely save payment details.", error);
        }
    }

    private Map<String, Object> razorpayRequest(String method, String path, Map<String, Object> body) {
        try {
            String credentials = Base64.getEncoder().encodeToString(
                    (keyId + ":" + keySecret).getBytes(StandardCharsets.UTF_8));
            HttpRequest.Builder request = HttpRequest.newBuilder()
                    .uri(URI.create(RAZORPAY_API + path))
                    .timeout(Duration.ofSeconds(20))
                    .header("Authorization", "Basic " + credentials)
                    .header("Content-Type", "application/json");
            if ("POST".equals(method)) {
                request.POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)));
            } else {
                request.GET();
            }
            HttpResponse<String> response = httpClient.send(request.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Razorpay could not complete the payment request.");
            }
            return objectMapper.readValue(response.body(), new TypeReference<>() {});
        } catch (IOException error) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Razorpay could not complete the payment request.", error);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Payment request was interrupted.", error);
        }
    }

    private void verifySignature(String orderId, String paymentId, String suppliedSignature) {
        try {
            Mac hmac = Mac.getInstance("HmacSHA256");
            hmac.init(new SecretKeySpec(keySecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            byte[] expected = hmac.doFinal((orderId + "|" + paymentId).getBytes(StandardCharsets.UTF_8));
            byte[] supplied = HexFormat.of().parseHex(suppliedSignature);
            if (!MessageDigest.isEqual(expected, supplied)) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment signature is invalid.");
            }
        } catch (IllegalArgumentException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Payment signature is invalid.", error);
        } catch (java.security.GeneralSecurityException error) {
            throw new IllegalStateException("Payment signature verification is unavailable.", error);
        }
    }

    private List<Map<String, Object>> listOfMaps(Object value) {
        if (!(value instanceof List<?> list)) return List.of();
        return list.stream()
                .filter(Map.class::isInstance)
                .map(item -> {
                    Map<String, Object> typed = new HashMap<>();
                    ((Map<?, ?>) item).forEach((key, mapValue) -> {
                        if (key instanceof String stringKey) typed.put(stringKey, mapValue);
                    });
                    return typed;
                })
                .toList();
    }

    private long toPaise(Object amount) {
        if (!(amount instanceof Number number)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Appointment fee is invalid.");
        }
        try {
            long paise = BigDecimal.valueOf(number.doubleValue()).movePointRight(2).longValueExact();
            if (paise <= 0) throw new ArithmeticException("Amount must be positive.");
            return paise;
        } catch (ArithmeticException error) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Appointment fee is invalid.", error);
        }
    }

    private long numberValue(Object value) {
        if (value instanceof Number number) return number.longValue();
        try {
            return Long.parseLong(String.valueOf(value));
        } catch (NumberFormatException error) {
            return Long.MIN_VALUE;
        }
    }

    private String requiredString(Map<String, Object> values, String key) {
        Object value = values.get(key);
        if (!(value instanceof String text) || text.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Razorpay returned an invalid response.");
        }
        return text;
    }
}
