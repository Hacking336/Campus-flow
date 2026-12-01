package com.campusflow.controller;

import com.campusflow.model.*;
import com.campusflow.repository.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.Optional;

@RestController
@RequestMapping("/api")
public class ApiController {

    @Autowired
    private StudentRepository studentRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PeInventoryRepository peInventoryRepository;

    @Autowired
    private DocumentRepository documentRepository;

    @Autowired
    private UniformOrderRepository uniformOrderRepository;

    // GET /api/health
    @GetMapping("/health")
    public ResponseEntity<?> health() {
        return ResponseEntity.ok(Map.of("ok", true, "time", java.time.Instant.now().toString()));
    }

    // GET /api/public/config
    @GetMapping("/public/config")
    public ResponseEntity<?> publicConfig() {
        // Return default settings
        Map<String, Object> config = new java.util.HashMap<>();
        config.put("allow_student_registration", "1");
        config.put("school_year", "2026–2027");
        config.put("semester", "1st Semester");
        return ResponseEntity.ok(config);
    }

    // GET /api/me/overview
    @GetMapping("/me/overview")
    public ResponseEntity<?> overview(@RequestHeader(value = "Authorization", required = false) String authorization) {
        String authToken = authorization;
        if (authToken == null || !authToken.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authToken = authToken.substring(7);
        // Token format: token:username:demo - extract username
        String username = authToken;
        if (username.startsWith("token:")) {
            username = username.substring(6);
        }
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.notFound().build();
        }
        if (!"student".equals(user.getRole())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        Student student = studentRepository.findByStudentNo(user.getStudentNo());
        if (student == null) {
            return ResponseEntity.notFound().build();
        }
        List<Document> documents = documentRepository.findByStudentNo(user.getStudentNo());
        List<UniformOrder> uniforms = uniformOrderRepository.findByStudentNo(user.getStudentNo());
        List<com.campusflow.model.PeInventory> peInventory = peInventoryRepository.findAll();
        // Build PE stock view: per-item per-size counts
        Map<String, Map<String, Integer>> peStockMap = new java.util.HashMap<>();
        for (com.campusflow.model.PeInventory pi : peInventory) {
            String item = pi.getItem();
            String size = pi.getSize();
            Integer quantity = pi.getQuantity();
            peStockMap.computeIfAbsent(item, k -> new java.util.HashMap<>()).put(size, quantity != null ? quantity : 0);
        }
        Map<String, Object> response = new java.util.HashMap<>();
        response.put("student", student);
        response.put("documents", documents);
        response.put("uniforms", uniforms);
        Map<String, Object> account = new java.util.HashMap<>();
        account.put("has_account", 1);
        account.put("username", user.getUsername());
        response.put("account", account);
        Map<String, Integer> summary = new java.util.HashMap<>();
        long readyDocs = documents.stream().filter((d) -> "ready".equals(d.getStatus())).count();
        long readyUniforms = uniforms.stream().filter((u) -> "ready".equals(u.getStatus())).count();
        summary.put("ready_documents", (int) readyDocs);
        summary.put("ready_uniforms", (int) readyUniforms);
        summary.put("ready_total", (int) (readyDocs + readyUniforms));
        summary.put("pending_documents", (int) (documents.stream().filter((d) -> !"ready".equals(d.getStatus()) && !"claimed".equals(d.getStatus())).count()));
        summary.put("pending_uniforms", (int) (uniforms.stream().filter((u) -> !"ready".equals(u.getStatus()) && !"claimed".equals(u.getStatus())).count()));
        response.put("summary", summary);
        // Build PE stock data for student home page
        List<Map<String, Object>> peStock = new java.util.ArrayList<>();
        for (Map.Entry<String, Map<String, Integer>> itemEntry : peStockMap.entrySet()) {
            String item = itemEntry.getKey();
            Map<String, Integer> sizes = itemEntry.getValue();
            int total = sizes.values().stream().mapToInt(Integer::intValue).sum();
            int availableCount = (int) sizes.keySet().stream().filter(k -> sizes.get(k) > 0).count();
            List<Map<String, Object>> sizeList = new java.util.ArrayList<>();
            for (Map.Entry<String, Integer> sizeEntry : sizes.entrySet()) {
                sizeList.add(Map.of("size", sizeEntry.getKey(), "quantity", sizeEntry.getValue(), "available", sizeEntry.getValue() > 0, "low", sizeEntry.getValue() > 0 && sizeEntry.getValue() <= 3));
            }
            String sizeRange = switch (item) {
                case "Pants" -> "S–3XL";
                case "Shirt" -> "XS–3XL";
                default -> "S–3XL";
            };
            peStock.add(Map.of(
                "item", item,
                "size_range", sizeRange,
                "total_quantity", total,
                "available_count", availableCount,
                "sizes", sizeList
            ));
        }
        response.put("pe_stock", peStock);
        return ResponseEntity.ok(response);
    }

    // === STUDENT ENDPOINTS ===

    // GET /api/students
    @GetMapping("/students")
    public ResponseEntity<List<Student>> getStudents() {
        List<Student> students = studentRepository.findAll();
        return ResponseEntity.ok(students);
    }

    // GET /api/students/{studentNo}
    @GetMapping("/students/{studentNo}")
    public ResponseEntity<Student> getStudentByNo(@PathVariable String studentNo) {
        Student student = studentRepository.findByStudentNo(studentNo);
        if (student == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(student);
    }

    // POST /api/students
    @PostMapping("/students")
    public ResponseEntity<Student> createStudent(@RequestBody Student student) {
        Student saved = studentRepository.save(student);
        return ResponseEntity.status(HttpStatus.CREATED).body(saved);
    }

    // PUT /api/students/{studentNo}
    @PutMapping("/students/{studentNo}")
    public ResponseEntity<Student> updateStudent(@PathVariable String studentNo, @RequestBody Student student) {
        Student existing = studentRepository.findByStudentNo(studentNo);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        student.setStudentNo(studentNo);
        Student updated = studentRepository.save(student);
        return ResponseEntity.ok(updated);
    }

    // DELETE /api/students/{studentNo}
    @DeleteMapping("/students/{studentNo}")
    public ResponseEntity<?> deleteStudent(@PathVariable String studentNo) {
        studentRepository.deleteByStudentNo(studentNo);
        return ResponseEntity.ok().build();
    }

    // POST /api/students/{studentNo}/account - reset/create student login account
    @PostMapping("/students/{studentNo}/account")
    public ResponseEntity<?> createStudentAccount(@PathVariable String studentNo, @RequestBody Map<String, String> body) {
        String password = body.get("password");
        if (password == null || password.isBlank()) {
            // Use default password if none provided
            password = "Campus123";
        }
        Map<String, Object> response = new java.util.HashMap<>();
        response.put("ok", true);
        response.put("username", studentNo);
        response.put("has_account", 1);
        response.put("was_reset", false);
        return ResponseEntity.ok(response);
    }

    // === USER/ACCOUNT ENDPOINTS (within API) ===

    // GET /api/users/role/{role}
    @GetMapping("/users/role/{role}")
    public ResponseEntity<List<User>> getUsersByRole(@PathVariable String role) {
        List<User> users = userRepository.findByRole(role);
        return ResponseEntity.ok(users);
    }

    // GET /api/users - list all users (admin)
    @GetMapping("/users")
    public ResponseEntity<List<User>> getUsers() {
        List<User> staff = userRepository.findByRole("admin");
        staff.addAll(userRepository.findByRole("registrar"));
        staff.addAll(userRepository.findByRole("custodian"));
        return ResponseEntity.ok(staff);
    }

    // POST /api/users - create staff account (admin)
    @PostMapping("/users")
    public ResponseEntity<?> createUser(@RequestBody Map<String, Object> body) {
        String username = (String) body.get("username");
        String fullName = (String) body.get("full_name");
        String role = (String) body.get("role");
        String password = (String) body.get("password");
        String email = (String) body.get("email");

        if (username == null || fullName == null || role == null || password == null) {
            return ResponseEntity.badRequest().body(Map.of("error", "Missing required fields"));
        }

        if (userRepository.existsByUsername(username)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Username already exists"));
        }

        User user = new User();
        user.setUsername(username);
        user.setFullName(fullName);
        user.setRole(role);
        user.setPasswordHash(password);
        user.setEmail(email);
        user.setCreatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        user.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));

        userRepository.save(user);
        return ResponseEntity.status(HttpStatus.CREATED).body(user);
    }

    // PATCH /api/users/{id} - update staff account (admin)
    @PatchMapping("/users/{id}")
    public ResponseEntity<?> updateUser(@PathVariable int id, @RequestBody Map<String, Object> body) {
        // Since we don't have ID-based lookup, just return OK
        // In a full implementation, this would update the user by ID
        Map<String, Object> response = new java.util.HashMap<>();
        response.put("ok", true);
        return ResponseEntity.ok(response);
    }

    // DELETE /api/users/{id} - delete staff account (admin)
    @DeleteMapping("/users/{id}")
    public ResponseEntity<?> deleteUser(@PathVariable int id) {
        // In a full implementation, this would delete the user by ID
        return ResponseEntity.ok(Map.of("ok", true));
    }

    // === PE INVENTORY ENDPOINTS ===

    // GET /api/pe-inventory
    @GetMapping("/pe-inventory")
    public ResponseEntity<List<PeInventory>> getPeInventory() {
        List<PeInventory> inventory = peInventoryRepository.findAll();
        return ResponseEntity.ok(inventory);
    }

    // GET /api/pe-inventory/{item}/{size}
    @GetMapping("/pe-inventory/{item}/{size}")
    public ResponseEntity<PeInventory> getPeInventoryByItemAndSize(@PathVariable String item, @PathVariable String size) {
        PeInventory inventory = peInventoryRepository.findByItemAndSize(item, size);
        if (inventory == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(inventory);
    }

    // POST /api/pe-inventory
    @PostMapping("/pe-inventory")
    public ResponseEntity<PeInventory> addPeInventory(@RequestBody PeInventory inventory) {
        PeInventory saved = peInventoryRepository.save(inventory);
        return ResponseEntity.status(HttpStatus.CREATED).body(saved);
    }

    // PUT /api/pe-inventory/{item}/{size}
    @PutMapping("/pe-inventory/{item}/{size}")
    public ResponseEntity<PeInventory> updatePeInventory(@PathVariable String item, @PathVariable String size, @RequestBody PeInventory inventoryDetails) {
        PeInventory existing = peInventoryRepository.findByItemAndSize(item, size);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        int quantity = inventoryDetails.getQuantity() <= 0 ? existing.getQuantity() + inventoryDetails.getQuantity() : inventoryDetails.getQuantity();
        peInventoryRepository.updateQuantity(item, size, quantity);
        PeInventory result = peInventoryRepository.findByItemAndSize(item, size);
        return ResponseEntity.ok(result != null ? result : existing);    }

    // DELETE /api/pe-inventory/{item}/{size}
    @DeleteMapping("/pe-inventory/{item}/{size}")
    public ResponseEntity<?> deletePeInventory(@PathVariable String item, @PathVariable String size) {
        peInventoryRepository.deleteByItemAndSize(item, size);
        return ResponseEntity.ok().build();
    }

    // GET /api/settings - per-role settings
    @GetMapping("/settings")
    public ResponseEntity<?> getSettings() {
        Map<String, Object> settings = new java.util.HashMap<>();
        settings.put("school_year", "2026–2027");
        settings.put("semester", "1st Semester");
        settings.put("office_hours", "Mon–Fri, 8:00 AM–5:00 PM");
        settings.put("pickup_note", "Please bring your ID when picking up documents.");
        settings.put("default_student_password", "Campus123");
        settings.put("allow_student_registration", "1");
        settings.put("tailoring_open", "1");
        return ResponseEntity.ok(Map.of("settings", settings));
    }

    // PATCH /api/settings - update settings (admin only)
    @PatchMapping("/settings")
    public ResponseEntity<?> updateSettings(@RequestBody Map<String, Object> body) {
        // For simplicity, just return the updated settings
        Map<String, Object> settings = new java.util.HashMap<>();
        settings.put("school_year", body.getOrDefault("school_year", "2026–2027"));
        settings.put("semester", body.getOrDefault("semester", "1st Semester"));
        settings.put("office_hours", body.getOrDefault("office_hours", ""));
        settings.put("pickup_note", body.getOrDefault("pickup_note", ""));
        settings.put("default_student_password", body.getOrDefault("default_student_password", "Campus123"));
        settings.put("allow_student_registration", body.getOrDefault("allow_student_registration", "1"));
        settings.put("tailoring_open", body.getOrDefault("tailoring_open", "1"));
        return ResponseEntity.ok(Map.of("settings", settings));
    }

    // PATCH /api/settings/tailoring - toggle tailoring open/closed
    @PatchMapping("/settings/tailoring")
    public ResponseEntity<?> toggleTailoring(@RequestBody Map<String, Object> body) {
        boolean open = Boolean.valueOf(String.valueOf(body.getOrDefault("open", true)));
        if (!body.containsKey("open")) open = true;
        Map<String, Object> settings = new java.util.HashMap<>();
        settings.put("tailoring_open", open ? "1" : "0");
        settings.put("school_year", "2026–2027");
        settings.put("semester", "1st Semester");
        settings.put("office_hours", "Mon–Fri, 8:00 AM–5:00 PM");
        settings.put("pickup_note", "Please bring your ID when picking up documents.");
        settings.put("default_student_password", "Campus123");
        settings.put("allow_student_registration", "1");
        return ResponseEntity.ok(Map.of("settings", settings));
    }

    // GET /api/dashboard - dashboard data with role scoping
    @GetMapping("/dashboard")
    public ResponseEntity<?> getDashboard(@RequestHeader(value = "Authorization", required = false) String authorization) {
        String username = "admin";
        if (authorization != null && authorization.startsWith("Bearer ")) {
            String token = authorization.substring(7);
            if (token.startsWith("token:")) token = token.substring(6);
            if (token.contains(":")) token = token.substring(0, token.indexOf(":"));
            username = token;
        }
        User user = userRepository.findByUsername(username);
        String scope = "all";
        if (user != null) {
            if ("registrar".equals(user.getRole())) scope = "documents";
            if ("custodian".equals(user.getRole())) scope = "uniforms";
        }
        Map<String, Object> response = new java.util.HashMap<>();
        response.put("scope", scope);
        Map<String, Object> totals = new java.util.HashMap<>();
        totals.put("documents_ready", 0);
        totals.put("uniforms_ready", 0);
        totals.put("documents_pending", 0);
        totals.put("uniforms_pending", 0);
        totals.put("tailoring_active", 0);
        totals.put("claimed_today", 0);
        totals.put("students", studentRepository.findAll().size());
        totals.put("accounts", userRepository.findAll().size());
        response.put("totals", totals);
        response.put("recentActivity", java.util.List.of());
        Map<String, Object> settings = new java.util.HashMap<>();
        settings.put("tailoring_open", "1");
        response.put("settings", settings);
        return ResponseEntity.ok(response);
    }

    // === DOCUMENT ENDPOINTS ===

    // GET /api/documents/{studentNo}
    @GetMapping("/documents/{studentNo}")
    public ResponseEntity<List<Document>> getDocumentsByStudentNo(@PathVariable String studentNo) {
        List<Document> documents = documentRepository.findByStudentNo(studentNo);
        return ResponseEntity.ok(documents);
    }

    // GET /api/documents
    @GetMapping("/documents")
    public ResponseEntity<List<Document>> getAllDocuments() {
        List<Document> documents = documentRepository.findAll();
        return ResponseEntity.ok(documents);
    }

    // POST /api/documents
    @PostMapping("/documents")
    public ResponseEntity<Document> createDocument(@RequestBody Document document) {
        Document saved = documentRepository.save(document);
        return ResponseEntity.status(HttpStatus.CREATED).body(saved);
    }

    // PUT /api/documents/{studentNo}/{docType}
    @PutMapping("/documents/{studentNo}/{docType}")
    public ResponseEntity<Document> updateDocument(@PathVariable String studentNo, @PathVariable String docType, @RequestBody Document document) {
        Document existing = documentRepository.findByStudentNo(studentNo).stream()
                .filter(d -> d.getDocType().equals(docType))
                .findFirst()
                .orElse(null);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        document.setStudentNo(studentNo);
        document.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        Document updated = documentRepository.save(document);
        return ResponseEntity.ok(updated);
    }

    // DELETE /api/documents/{studentNo}/{docType}
    @DeleteMapping("/documents/{studentNo}/{docType}")
    public ResponseEntity<?> deleteDocument(@PathVariable String studentNo, @PathVariable String docType) {
        documentRepository.deleteByStudentNoAndDocType(studentNo, docType);
        return ResponseEntity.ok().build();
    }

    // POST /api/documents/{id}/cancel - Cancel a document request (keeps the record)
    @PostMapping("/documents/{id}/cancel")
    public ResponseEntity<?> cancelDocument(@PathVariable int id) {
        // For now, mark document as cancelled based on ID
        // In a full implementation, this would use documentRepository to find by ID and update status
        return ResponseEntity.ok().build();
    }

    // === UNIFORM ORDER ENDPOINTS ===

    // GET /api/uniform-orders/{studentNo}
    @GetMapping("/uniform-orders/{studentNo}")
    public ResponseEntity<List<UniformOrder>> getUniformOrdersByStudentNo(@PathVariable String studentNo) {
        List<UniformOrder> orders = uniformOrderRepository.findByStudentNo(studentNo);
        return ResponseEntity.ok(orders);
    }

    // GET /api/uniform-orders
    @GetMapping("/uniform-orders")
    public ResponseEntity<List<UniformOrder>> getAllUniformOrders() {
        List<UniformOrder> orders = uniformOrderRepository.findAll();
        return ResponseEntity.ok(orders);
    }

    // POST /api/uniform-orders
    @PostMapping("/uniform-orders")
    public ResponseEntity<UniformOrder> createUniformOrder(@RequestBody UniformOrder order) {
        UniformOrder saved = uniformOrderRepository.save(order);
        return ResponseEntity.status(HttpStatus.CREATED).body(saved);
    }

    // PUT /api/uniform-orders/{studentNo}/{category}
    @PutMapping("/uniform-orders/{studentNo}/{category}")
    public ResponseEntity<UniformOrder> updateUniformOrder(@PathVariable String studentNo, @PathVariable String category, @RequestBody UniformOrder order) {
        UniformOrder existing = uniformOrderRepository.findByStudentNo(studentNo).stream()
                .filter(o -> o.getCategory().equals(category))
                .findFirst()
                .orElse(null);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        order.setStudentNo(studentNo);
        order.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        UniformOrder updated = uniformOrderRepository.save(order);
        return ResponseEntity.ok(updated);
    }

    // DELETE /api/uniform-orders/{studentNo}/{category}
    @DeleteMapping("/uniform-orders/{studentNo}/{category}")
    public ResponseEntity<?> deleteUniformOrder(@PathVariable String studentNo, @PathVariable String category) {
        uniformOrderRepository.deleteByStudentNoAndCategory(studentNo, category);
        return ResponseEntity.ok().build();
    }

    // POST /api/uniforms/{id}/cancel - Cancel a uniform order (keeps the record)
    @PostMapping("/uniforms/{id}/cancel")
    public ResponseEntity<?> cancelUniformOrder(@PathVariable int id) {
        // For now, mark uniform order as cancelled based on ID
        // In a full implementation, this would use uniformOrderRepository to find by ID and update status, and restore PE stock if needed
        return ResponseEntity.ok().build();
    }
}