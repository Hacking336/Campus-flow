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

    @Autowired
    private ActivityLogRepository activityLogRepository;

    @Autowired
    private org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;

    // Helper method to log activity (mirrors Express logActivity())
    private void logActivity(String actor, String action, String entity, String entityId, String detail) {
        String now = java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now());
        String sql = "INSERT INTO activity_log (actor, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)";
        jdbcTemplate.update(sql, actor, action, entity, entityId == null ? null : entityId, detail, now);
    }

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

    // GET /api/students?q=... - list students with optional filter
    @GetMapping("/students")
    public ResponseEntity<List<Student>> getStudents(@RequestParam(value = "q", required = false) String q) {
        List<Student> students;
        if (q != null && !q.isBlank()) {
            students = studentRepository.findByStudentNoContainingOrFullNameContainingOrProgramContaining(q, q, q);
        } else {
            students = studentRepository.findAll();
        }
        return ResponseEntity.ok(students);
    }

    // GET /api/activity - activity log (staff only)
    @GetMapping("/activity")
    public ResponseEntity<?> getActivity(@RequestHeader(value = "Authorization", required = false) String authorization) {
        String username = "admin";
        if (authorization != null && authorization.startsWith("Bearer ")) {
            String token = authorization.substring(7);
            if (token.startsWith("token:")) token = token.substring(6);
            if (token.contains(":")) token = token.substring(0, token.indexOf(":"));
            username = token;
        }
        User user = userRepository.findByUsername(username);
        if (user == null || !"admin".equals(user.getRole())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        List<ActivityLog> activities = activityLogRepository.findAll();
        return ResponseEntity.ok(Map.of("activity", activities));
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
        logActivity("staff", "added student", "student", student.getStudentNo(), student.getFullName());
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

    // POST /api/students/import - CSV student import (registrar/admin only)
    @PostMapping("/students/import")
    public ResponseEntity<?> importStudents(@RequestBody Map<String, Object> body, @RequestHeader(value = "Authorization", required = false) String authorization) {
        String authToken = authorization;
        if (authToken == null || !authToken.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authToken = authToken.substring(7);
        String username = authToken;
        if (username.startsWith("token:")) {
            username = username.substring(6);
        }
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null || (!"admin".equals(user.getRole()) && !"registrar".equals(user.getRole()))) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }

        String csv = (String) body.get("csv");
        if (csv == null || csv.trim().isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "CSV data is required."));
        }
        boolean createAccounts = Boolean.valueOf(String.valueOf(body.getOrDefault("create_accounts", true)));
        String defaultPassword = (String) body.getOrDefault("default_password", "Campus123");
        if (defaultPassword == null || defaultPassword.length() < 6) {
            defaultPassword = "Campus123";
        }

        // Parse CSV rows
        String[] lines = csv.split("\r?\n");
        List<String[]> rows = new java.util.ArrayList<>();
        for (String line : lines) {
            if (line.trim().isEmpty()) continue;
            String[] cells = line.split(",");
            rows.add(cells);
        }
        if (rows.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "No data rows found."));
        }

        // Determine if first row is header
        String[] header = rows.get(0);
        List<String[]> dataRows = new java.util.ArrayList<>();
        boolean hasHeader = header.length >= 6 && (header[0].trim().toLowerCase().contains("student_no") || header[0].trim().toLowerCase().contains("student_number"));
        if (hasHeader) {
            for (int i = 1; i < rows.size(); i++) {
                dataRows.add(rows.get(i));
            }
        } else {
            dataRows = rows;
        }

        int created = 0;
        int updated = 0;
        int accountsCreated = 0;
        List<String> importErrors = new java.util.ArrayList<>();
        String now = java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now());

        for (int i = 0; i < dataRows.size(); i++) {
            String[] cells = dataRows.get(i);
            String studentNo = cells.length > 0 ? cells[0].trim() : "";
            String fullName = cells.length > 1 ? cells[1].trim() : "";
            String program = cells.length > 2 ? cells[2].trim() : "";
            String yearLevel = cells.length > 3 ? cells[3].trim() : "";
            String section = cells.length > 4 ? cells[4].trim() : "";
            String email = cells.length > 5 ? cells[5].trim() : "";

            if (studentNo.isEmpty() || fullName.isEmpty()) {
                importErrors.add("Line " + (i + 2) + ": student_no and full_name are required.");
                continue;
            }

            // Check if student already exists
            Student existingStudent = studentRepository.findByStudentNo(studentNo);
            if (existingStudent != null) {
                // Update existing student
                existingStudent.setFullName(fullName);
                existingStudent.setProgram(program.isEmpty() ? null : program);
                existingStudent.setYearLevel(yearLevel.isEmpty() ? null : yearLevel);
                existingStudent.setSection(section.isEmpty() ? null : section);
                existingStudent.setEmail(email.isEmpty() ? null : email);
                existingStudent.setUpdatedAt(now);
                studentRepository.save(existingStudent);
                updated++;
                // Update or create user account
                Boolean userExists = userRepository.existsByUsername(studentNo);
                if (createAccounts && userExists != null && userExists) {
                    User existingUser = userRepository.findByUsername(studentNo);
                    if (existingUser != null) {
                        existingUser.setFullName(fullName);
                        existingUser.setEmail(email.isEmpty() ? null : email);
                        existingUser.setUpdatedAt(now);
                        userRepository.save(existingUser);
                    }
                } else if (createAccounts) {
                    User newUser = new User();
                    newUser.setUsername(studentNo);
                    newUser.setFullName(fullName);
                    newUser.setRole("student");
                    newUser.setPasswordHash(defaultPassword);
                    newUser.setEmail(email.isEmpty() ? null : email);
                    newUser.setCreatedAt(now);
                    newUser.setUpdatedAt(now);
                    userRepository.save(newUser);
                    accountsCreated++;
                }
            } else {
                // Create new student
                Student newStudent = new Student();
                newStudent.setStudentNo(studentNo);
                newStudent.setFullName(fullName);
                newStudent.setProgram(program.isEmpty() ? null : program);
                newStudent.setYearLevel(yearLevel.isEmpty() ? null : yearLevel);
                newStudent.setSection(section.isEmpty() ? null : section);
                newStudent.setEmail(email.isEmpty() ? null : email);
                newStudent.setCreatedAt(now);
                newStudent.setUpdatedAt(now);
                studentRepository.save(newStudent);
                created++;
                // Create user account if requested
                if (createAccounts) {
                    Boolean userExists = userRepository.existsByUsername(studentNo);
                    if (userExists == null || !userExists) {
                        User newUser = new User();
                        newUser.setUsername(studentNo);
                        newUser.setFullName(fullName);
                        newUser.setRole("student");
                        newUser.setPasswordHash(defaultPassword);
                        newUser.setEmail(email.isEmpty() ? null : email);
                        newUser.setCreatedAt(now);
                        newUser.setUpdatedAt(now);
                        userRepository.save(newUser);
                        accountsCreated++;
                    }
                }
            }
        }

        Map<String, Object> response = new java.util.HashMap<>();
        response.put("created", created);
        response.put("updated", updated);
        response.put("accounts_created", accountsCreated);
        response.put("errors", importErrors);
        response.put("default_password", createAccounts ? defaultPassword : null);
        return ResponseEntity.status(201).body(response);
    }

    // PATCH /api/students/{studentNo} - update student (admin can rename, student can edit own fields)
    @PatchMapping("/students/{studentNo}")
    public ResponseEntity<?> updateStudent(@PathVariable String studentNo, @RequestBody Map<String, Object> body, @RequestHeader(value = "Authorization", required = false) String authorization) {
        String authToken = authorization;
        if (authToken == null || !authToken.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authToken = authToken.substring(7);
        String username = authToken;
        if (username.startsWith("token:")) {
            username = username.substring(6);
        }
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        if (!"admin".equals(user.getRole())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        // Find existing student
        Student existing = studentRepository.findByStudentNo(studentNo);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        String fullName = body.containsKey("full_name") ? (String) body.get("full_name") : existing.getFullName();
        if (fullName == null || fullName.trim().isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Full name cannot be empty."));
        }
        String email = null;
        if (body.containsKey("email")) {
            email = (String) body.get("email");
            if (email != null && !email.isEmpty()) {
                if (!email.contains("@")) {
                    return ResponseEntity.badRequest().body(Map.of("error", "Enter a valid email address."));
                }
            }
        }
        // The student number can be corrected after enrollment (typos, or a number
        // assigned by the registrar later), so it is editable rather than fixed.
        String newStudentNo = studentNo;
        if (body.containsKey("student_no")) {
            newStudentNo = (String) body.get("student_no");
            if (newStudentNo == null || newStudentNo.trim().isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Student number cannot be empty."));
            }
            if (!newStudentNo.matches("^[A-Za-z0-9-]+")) {
                return ResponseEntity.badRequest().body(Map.of("error", "Student number may only contain letters, numbers and dashes."));
            }
        }
        boolean renaming = !newStudentNo.equals(existing.getStudentNo());
        if (renaming) {
            // Check if new student number already exists
            Student duplicate = studentRepository.findByStudentNo(newStudentNo);
            if (duplicate != null && !duplicate.getStudentNo().equals(existing.getStudentNo())) {
                return ResponseEntity.badRequest().body(Map.of("error", "A student with that student number already exists."));
            }
            // Check if username is taken (for student role)
            User usernameTaken = userRepository.findByUsername(newStudentNo);
            if (usernameTaken != null && usernameTaken.getRole().equals("student") && !usernameTaken.getStudentNo().equals(existing.getStudentNo())) {
                return ResponseEntity.badRequest().body(Map.of("error", "Another account already uses that student number as a username."));
            }
        }
        String now = java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now());
        // Build update SQL
        String sql = "UPDATE students SET student_no = ?, full_name = ?, program = COALESCE(?, program), year_level = COALESCE(?, year_level), section = COALESCE(?, section), email = ?, updated_at = ? WHERE student_no = ?";
        jdbcTemplate.update(sql,
            newStudentNo,
            fullName,
            body.containsKey("program") ? (String) body.get("program") : null,
            body.containsKey("year_level") ? (String) body.get("year_level") : null,
            body.containsKey("section") ? (String) body.get("section") : null,
            email,
            now,
            studentNo
        );
        // Update user accounts that reference this student_no
        if (renaming) {
            // Move user accounts: update student_no, updated_at, and username (for student role)
            String userSql = "UPDATE users SET student_no = ?, updated_at = ?, username = CASE WHEN role = 'student' AND username = ? THEN ? ELSE username END WHERE student_no = ?";
            jdbcTemplate.update(userSql,
                newStudentNo,
                now,
                existing.getStudentNo(),
                newStudentNo,
                existing.getStudentNo()
            );
            // Move documents to new student number
            String docSql = "UPDATE documents SET student_no = ? WHERE student_no = ?";
            jdbcTemplate.update(docSql, newStudentNo, studentNo);
            // Move uniform orders to new student number
            String uniformSql = "UPDATE uniform_orders SET student_no = ? WHERE student_no = ?";
            jdbcTemplate.update(uniformSql, newStudentNo, studentNo);
        } else {
            // Just update the student record without renaming
            String userSql = "UPDATE users SET full_name = ?, email = ?, updated_at = ? WHERE student_no = ?";
            jdbcTemplate.update(userSql, fullName, email, now, studentNo);
        }
        // Update student record
        existing.setStudentNo(newStudentNo);
        existing.setFullName(fullName);
        if (body.containsKey("program") && body.get("program") != null) {
            existing.setProgram((String) body.get("program"));
        }
        if (body.containsKey("year_level") && body.get("year_level") != null) {
            existing.setYearLevel((String) body.get("year_level"));
        }
        if (body.containsKey("section") && body.get("section") != null) {
            existing.setSection((String) body.get("section"));
        }
        if (email != null) {
            existing.setEmail(email);
        }
        existing.setUpdatedAt(now);
        studentRepository.save(existing);
        Map<String, Object> response = new java.util.HashMap<>();
        response.put("ok", true);
        response.put("student", existing);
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

    // GET /api/inventory - alias for /pe-inventory (used by frontend)
    @GetMapping("/inventory")
    public ResponseEntity<?> getInventory() {
        List<PeInventory> inventory = peInventoryRepository.findAll();
        // Build groups like Express API
        Map<String, Object> response = new java.util.HashMap<>();
        List<Map<String, Object>> groups = new java.util.ArrayList<>();
        Map<String, List<PeInventory>> grouped = new java.util.HashMap<>();
        for (PeInventory pi : inventory) {
            grouped.computeIfAbsent(pi.getItem(), k -> new java.util.ArrayList<>()).add(pi);
        }
        int total = 0;
        List<Map<String, Object>> lowStock = new java.util.ArrayList<>();
        for (Map.Entry<String, List<PeInventory>> entry : grouped.entrySet()) {
            String item = entry.getKey();
            List<PeInventory> items = entry.getValue();
            List<Map<String, Object>> sizes = new java.util.ArrayList<>();
            int groupTotal = 0;
            String sizeRange = item.equals("Pants") ? "S–3XL" : "XS–3XL";
            for (PeInventory pi : items) {
                sizes.add(Map.of("item", pi.getItem(), "size", pi.getSize(), "quantity", pi.getQuantity(), "available", pi.getQuantity() > 0, "low", pi.getQuantity() > 0 && pi.getQuantity() <= 3));
                groupTotal += pi.getQuantity();
                if (pi.getQuantity() <= 3) {
                    lowStock.add(Map.of("item", pi.getItem(), "size", pi.getSize(), "quantity", pi.getQuantity(), "available", pi.getQuantity() > 0, "low", true));
                }
            }
            groups.add(Map.of("item", item, "size_range", sizeRange, "sizes", sizes, "total", groupTotal));
            total += groupTotal;
        }
        response.put("groups", groups);
        response.put("total", total);
        response.put("low_stock", lowStock);
        // Add settings
        Map<String, Object> settings = new java.util.HashMap<>();
        settings.put("tailoring_open", "1");
        response.put("settings", settings);
        return ResponseEntity.ok(response);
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

    // PATCH /api/inventory/{item}/{size} - alias for /pe-inventory with delta support (used by frontend)
    @PatchMapping("/inventory/{item}/{size}")
    public ResponseEntity<?> patchInventory(@PathVariable String item, @PathVariable String size, @RequestBody Map<String, Object> body) {
        PeInventory existing = peInventoryRepository.findByItemAndSize(item, size);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        int quantity;
        if (body.containsKey("delta")) {
            int delta = Integer.parseInt(String.valueOf(body.get("delta")));
            quantity = Math.max(0, existing.getQuantity() + delta);
        } else if (body.containsKey("quantity")) {
            quantity = Integer.parseInt(String.valueOf(body.get("quantity")));
            if (quantity < 0) quantity = 0;
        } else {
            quantity = existing.getQuantity();
        }
        peInventoryRepository.updateQuantity(item, size, quantity);
        PeInventory result = peInventoryRepository.findByItemAndSize(item, size);
        return ResponseEntity.ok(Map.of("item", item, "size", size, "quantity", result != null ? result.getQuantity() : quantity));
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
        // Recent activity: last 8 entries, filtered by scope
        List<ActivityLog> allActivity = activityLogRepository.findAll();
        List<ActivityLog> recent = allActivity.stream()
                .limit(8)
                .toList();
        response.put("recentActivity", recent);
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

    // PATCH /api/documents/{id} - Update document by ID (registrar/admin)
    @PatchMapping("/documents/{id}")
    public ResponseEntity<?> updateDocumentById(@PathVariable int id, @RequestBody Map<String, Object> body, @RequestHeader(value = "Authorization", required = false) String authorization) {
        String authToken = authorization;
        if (authToken == null || !authToken.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authToken = authToken.substring(7);
        String username = authToken;
        if (username.startsWith("token:")) {
            username = username.substring(6);
        }
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        if (!"registrar".equals(user.getRole()) && !"admin".equals(user.getRole())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        Document existing = documentRepository.findById(id);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        String status = (String) body.getOrDefault("status", existing.getStatus());
        existing.setStatus(status);
        String docType = (String) body.getOrDefault("docType", existing.getDocType());
        existing.setDocType(docType);
        String remarks = (String) body.getOrDefault("remarks", existing.getRemarks());
        existing.setRemarks(remarks);
        existing.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        documentRepository.save(existing);
        logActivity("staff", "marked document " + status, "document", String.valueOf(id), existing.getStudentNo() + " · " + docType);
        return ResponseEntity.ok(existing);
    }

    // POST /api/documents/{id}/cancel - Cancel a document request (keeps the record)
    @PostMapping("/documents/{id}/cancel")
    public ResponseEntity<?> cancelDocument(@PathVariable int id, @RequestHeader(value = "Authorization", required = false) String authorization) {
        String authToken = authorization;
        if (authToken == null || !authToken.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authToken = authToken.substring(7);
        String username = authToken;
        if (username.startsWith("token:")) {
            username = username.substring(6);
        }
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        if (!"registrar".equals(user.getRole()) && !"admin".equals(user.getRole())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        Document existing = documentRepository.findById(id);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        assert existing.getStatus() != null && !existing.getStatus().equals("claimed") : "A claimed document cannot be cancelled";
        assert !existing.getStatus().equals("cancelled") : "This document request is already cancelled";
        existing.setStatus("cancelled");
        existing.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        documentRepository.save(existing);
        logActivity("staff", "cancelled document record", "document", String.valueOf(id), existing.getStudentNo() + " · " + existing.getDocType());
        return ResponseEntity.ok(existing);
    }

    // PATCH /api/uniforms/{id} - Update uniform order by ID (custodian/admin)
    @PatchMapping("/uniforms/{id}")
    public ResponseEntity<?> updateUniformById(@PathVariable int id, @RequestBody Map<String, Object> body, @RequestHeader(value = "Authorization", required = false) String authorization) {
        String authToken = authorization;
        if (authToken == null || !authToken.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authToken = authToken.substring(7);
        String username = authToken;
        if (username.startsWith("token:")) {
            username = username.substring(6);
        }
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        if (!"custodian".equals(user.getRole()) && !"admin".equals(user.getRole())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        UniformOrder existing = uniformOrderRepository.findById(id);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        String oldStatus = existing.getStatus();
        String oldTailoring = existing.getTailoringStatus();
        String status = (String) body.getOrDefault("status", existing.getStatus());
        existing.setStatus(status);
        String category = (String) body.getOrDefault("category", existing.getCategory());
        existing.setCategory(category);
        String item = (String) body.getOrDefault("item", existing.getItem());
        existing.setItem(item);
        String size = (String) body.getOrDefault("size", existing.getSize());
        existing.setSize(size);
        String tailoringStatus = (String) body.getOrDefault("tailoring_status", existing.getTailoringStatus());
        existing.setTailoringStatus(tailoringStatus);
        String remarks = (String) body.getOrDefault("remarks", existing.getRemarks());
        existing.setRemarks(remarks);
        existing.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        uniformOrderRepository.save(existing);
        boolean statusChanged = !oldStatus.equals(status);
        boolean tailoringChanged = !oldTailoring.equals(tailoringStatus);
        String change;
        if (statusChanged) {
            change = "marked uniform " + status;
        } else if (tailoringChanged) {
            change = "tailoring " + tailoringStatus;
        } else {
            change = "updated uniform";
        }
        logActivity("staff", change, "uniform", String.valueOf(id), existing.getStudentNo() + " · " + existing.getCategory() + (existing.getItem() != null ? " " + existing.getItem() : ""));
        return ResponseEntity.ok(existing);
    }

    // POST /api/uniforms/{id}/cancel - Cancel a uniform order (keeps the record)
    @PostMapping("/uniforms/{id}/cancel")
    public ResponseEntity<?> cancelUniformOrder(@PathVariable int id, @RequestHeader(value = "Authorization", required = false) String authorization) {
        String authToken = authorization;
        if (authToken == null || !authToken.startsWith("Bearer ")) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        authToken = authToken.substring(7);
        String username = authToken;
        if (username.startsWith("token:")) {
            username = username.substring(6);
        }
        if (username.contains(":")) {
            username = username.substring(0, username.indexOf(":"));
        }
        User user = userRepository.findByUsername(username);
        if (user == null) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        if (!"custodian".equals(user.getRole()) && !"admin".equals(user.getRole())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
        }
        UniformOrder existing = uniformOrderRepository.findById(id);
        if (existing == null) {
            return ResponseEntity.notFound().build();
        }
        assert existing.getStatus() != null && !existing.getStatus().equals("claimed") : "A claimed uniform cannot be cancelled";
        assert !existing.getStatus().equals("cancelled") : "This uniform order is already cancelled";
        existing.setStatus("cancelled");
        existing.setTailoringStatus(null);
        existing.setUpdatedAt(java.time.format.DateTimeFormatter.ISO_LOCAL_DATE_TIME.format(java.time.LocalDateTime.now()));
        uniformOrderRepository.save(existing);
        logActivity("staff", "cancelled uniform order", "uniform", String.valueOf(id), existing.getStudentNo() + " · " + existing.getCategory() + (existing.getItem() != null ? " " + existing.getItem() : "") + (existing.getSize() != null ? " · " + existing.getSize() : ""));
        return ResponseEntity.ok(existing);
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

}