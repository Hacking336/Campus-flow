package com.campusflow.controller;

import com.campusflow.model.User;
import com.campusflow.model.Student;
import com.campusflow.repository.UserRepository;
import com.campusflow.repository.StudentRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthenticationController {

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private StudentRepository studentRepository;

    // POST /api/auth/login - login with username/password (staff) or student number (students)
    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody Map<String, String> credentials) {
        // The React client posts { identifier, password }, mirroring the Express API.
        String username = credentials.get("identifier") != null
                ? credentials.get("identifier")
                : credentials.get("username");
        String password = credentials.get("password");

        if (username == null || username.isBlank()) {
            return ResponseEntity.badRequest()
                    .body(Map.of("error", "Enter your student number or staff username."));
        }

        // Try to find user by username (staff accounts)
        User user = userRepository.findByUsername(username);

        // If not found by username, try by student number (student accounts)
        if (user == null) {
            // Check if the username looks like a student number pattern
            if (username.matches("^20\\d{3}-\\d{5}$")) {
                // Student login - verify password and check if student exists
                String defaultPassword = "Campus123";
                if (password != null && password.equals(defaultPassword)) {
                    // Check if a user with this student number exists
                    user = userRepository.findByUsername(username);
                    // If no user found with that username, create one automatically
                    if (user == null) {
                        user = new User();
                        user.setUsername(username);
                        user.setPasswordHash(password);
                        user.setRole("student");
                        user.setFullName("Student " + username);
                        user.setStudentNo(username);
                        user.setCreatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
                        user.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
                        userRepository.save(user);
                    }
                }
            }
        }

        if (user == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Invalid username or password"));
        }

        // Verify password against the stored hash (plaintext comparison, mirroring the Express seed).
        if (password == null || !password.equals(user.getPasswordHash())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Invalid username or password"));
        }

        // Generate token
        String token = "token:" + user.getUsername() + ":demo";

        Map<String, Object> response = new HashMap<>();
        response.put("ok", true);
        response.put("token", token);
        Map<String, Object> userInfo = new HashMap<>();
        userInfo.put("username", user.getUsername());
        userInfo.put("role", user.getRole());
        userInfo.put("fullName", user.getFullName());
        userInfo.put("studentNo", user.getStudentNo());
        response.put("user", userInfo);

        return ResponseEntity.ok(response);
    }

    // POST /api/auth/register
    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody Map<String, String> userData) {
        String username = userData.get("username");
        String password = userData.get("password");
        String fullName = userData.get("fullName");
        String email = userData.get("email");
        String role = userData.getOrDefault("role", "student");
        String studentNo = userData.get("studentNo");

        if (username == null || password == null || fullName == null || email == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Missing required fields"));
        }

        if (userRepository.existsByUsername(username)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Username already exists"));
        }

        User user = new User();
        user.setUsername(username);
        user.setPasswordHash(password);
        user.setRole(role);
        user.setFullName(fullName);
        user.setEmail(email);
        user.setStudentNo(studentNo);
        user.setAvatar(null);
        user.setCreatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        user.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));

        userRepository.save(user);

        String token = "token:" + user.getUsername() + ":demo";

        Map<String, Object> response = new HashMap<>();
        response.put("ok", true);
        response.put("token", token);
        Map<String, Object> userInfo = new HashMap<>();
        userInfo.put("username", user.getUsername());
        userInfo.put("role", user.getRole());
        userInfo.put("fullName", user.getFullName());
        userInfo.put("studentNo", user.getStudentNo());
        response.put("user", userInfo);

        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    // POST /api/auth/logout
    @PostMapping("/logout")
    public ResponseEntity<?> logout(@RequestBody Map<String, String> request) {
        String token = request.get("token");
        return ResponseEntity.ok(Map.of("ok", true));
    }

    // PATCH /api/auth/profile - update user profile (registrar/admin)
    @PatchMapping("/profile")
    public ResponseEntity<?> profile(@RequestBody Map<String, Object> body, @RequestParam(required = false) String token, @RequestHeader(required = false) String authorization) {
        String authToken = token;
        if (authToken == null && authorization != null && authorization.startsWith("Bearer ")) {
            authToken = authorization.substring(7);
        }
        if (authToken == null || !authToken.startsWith("token:")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Missing or invalid token"));
        }
        // Token format: token:username:demo - extract username
        String usernamePart = authToken.substring(6);
        String username = usernamePart.contains(":") ? usernamePart.substring(0, usernamePart.indexOf(":")) : usernamePart;
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "User not found"));
        }

        // Apply profile updates
        if (body.containsKey("full_name")) {
            String fullName = (String) body.get("full_name");
            if (fullName == null || fullName.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Full name cannot be empty."));
            }
            user.setFullName(fullName);
        }
        if (body.containsKey("email")) {
            String email = (String) body.get("email");
            if (email != null && !email.isEmpty()) {
                if (!email.matches("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")) {
                    return ResponseEntity.badRequest().body(Map.of("error", "Enter a valid email address."));
                }
                user.setEmail(email);
            }
        }
        if (body.containsKey("role")) {
            String role = (String) body.get("role");
            if (!"student".equals(user.getRole()) && (role.equals("registrar") || role.equals("custodian") || role.equals("admin"))) {
                user.setRole(role);
            }
        }
        if (body.containsKey("student_no")) {
            user.setStudentNo((String) body.get("student_no"));
            // Also update the students table if student_no is set
            if (user.getStudentNo() != null) {
                // Find and update student record
                Student student = studentRepository.findByStudentNo(user.getStudentNo());
                if (student != null) {
                    if (body.containsKey("full_name")) {
                        student.setFullName((String) body.get("full_name"));
                    }
                    if (body.containsKey("program")) {
                        student.setProgram((String) body.get("program"));
                    }
                    if (body.containsKey("year_level")) {
                        student.setYearLevel((String) body.get("year_level"));
                    }
                    if (body.containsKey("section")) {
                        student.setSection((String) body.get("section"));
                    }
                    if (body.containsKey("email")) {
                        student.setEmail((String) body.get("email"));
                    }
                    student.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
                    studentRepository.save(student);
                }
            }
        }
        user.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        userRepository.save(user);

        Map<String, Object> response = new HashMap<>();
        response.put("ok", true);
        Map<String, Object> userInfo = new HashMap<>();
        userInfo.put("username", user.getUsername() != null ? user.getUsername() : "");
        userInfo.put("role", user.getRole() != null ? user.getRole() : "");
        userInfo.put("fullName", user.getFullName() != null ? user.getFullName() : "");
        userInfo.put("studentNo", user.getStudentNo() != null ? user.getStudentNo() : "");
        userInfo.put("email", user.getEmail() != null ? user.getEmail() : "");
        userInfo.put("avatar", user.getAvatar() != null ? user.getAvatar() : "");
        response.put("user", userInfo);
        return ResponseEntity.ok(response);
    }

    // GET /api/auth/profile - get user profile
    @GetMapping("/profile")
    public ResponseEntity<?> profileGet(@RequestParam(required = false) String token, @RequestHeader(required = false) String authorization) {
        String authToken = token;
        if (authToken == null && authorization != null && authorization.startsWith("Bearer ")) {
            authToken = authorization.substring(7);
        }
        if (authToken == null || !authToken.startsWith("token:")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Missing or invalid token"));
        }
        // Token format: token:username:demo - extract username
        String usernamePart = authToken.substring(6);
        String username = usernamePart.contains(":") ? usernamePart.substring(0, usernamePart.indexOf(":")) : usernamePart;
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "User not found"));
        }

        Map<String, Object> response = new HashMap<>();
        response.put("ok", true);
        Map<String, Object> userInfo = new HashMap<>();
        userInfo.put("username", user.getUsername() != null ? user.getUsername() : "");
        userInfo.put("role", user.getRole() != null ? user.getRole() : "");
        userInfo.put("fullName", user.getFullName() != null ? user.getFullName() : "");
        userInfo.put("studentNo", user.getStudentNo() != null ? user.getStudentNo() : "");
        userInfo.put("email", user.getEmail() != null ? user.getEmail() : "");
        userInfo.put("avatar", user.getAvatar() != null ? user.getAvatar() : "");
        response.put("user", userInfo);
        return ResponseEntity.ok(response);
    }

    // GET /api/auth/me - get current user and student info (used by frontend refresh)
    @GetMapping("/me")
    public ResponseEntity<?> me(@RequestParam(required = false) String token, @RequestHeader(required = false) String authorization) {
        String authToken = token;
        if (authToken == null && authorization != null && authorization.startsWith("Bearer ")) {
            authToken = authorization.substring(7);
        }
        if (authToken == null || !authToken.startsWith("token:")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        // Token format: token:username:demo - extract username
        String username = authToken.substring(6);
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).build();
        }
        Student student = studentRepository.findByStudentNo(user.getStudentNo());
        Map<String, Object> response = new HashMap<>();
        Map<String, Object> userInfo = new HashMap<>();
        userInfo.put("username", user.getUsername() != null ? user.getUsername() : "");
        userInfo.put("role", user.getRole() != null ? user.getRole() : "");
        userInfo.put("fullName", user.getFullName() != null ? user.getFullName() : "");
        userInfo.put("studentNo", user.getStudentNo() != null ? user.getStudentNo() : "");
        userInfo.put("email", user.getEmail() != null ? user.getEmail() : "");
        userInfo.put("avatar", user.getAvatar() != null ? user.getAvatar() : "");
        response.put("user", userInfo);
        if (student != null) {
            Map<String, Object> studentInfo = new HashMap<>();
            studentInfo.put("studentNo", student.getStudentNo());
            studentInfo.put("fullName", student.getFullName());
            studentInfo.put("program", student.getProgram());
            studentInfo.put("yearLevel", student.getYearLevel());
            studentInfo.put("section", student.getSection());
            studentInfo.put("email", student.getEmail());
            studentInfo.put("createdAt", student.getCreatedAt());
            studentInfo.put("updatedAt", student.getUpdatedAt());
            response.put("student", studentInfo);
        } else {
            response.put("student", null);
        }
        return ResponseEntity.ok(response);
    }

    // POST /api/auth/change-password
    @PostMapping("/change-password")
    public ResponseEntity<?> changePassword(@RequestBody Map<String, String> data) {
        String token = data.get("token");
        String newPassword = data.get("newPassword");

        if (token == null || !token.startsWith("token:") || newPassword == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Missing required fields"));
        }

        String username = token.substring(6);
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                    .body(Map.of("error", "User not found"));
        }

        user.setPasswordHash(newPassword);
        userRepository.save(user);

        return ResponseEntity.ok(Map.of("ok", true));
    }
}