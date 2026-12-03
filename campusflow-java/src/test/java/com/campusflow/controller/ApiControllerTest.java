package com.campusflow.controller;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;

import com.campusflow.model.ActivityLog;
import com.campusflow.repository.ActivityLogRepository;

import java.util.List;

@SpringBootTest
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class ApiControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ActivityLogRepository activityLogRepository;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void setUp() {
        activityLogRepository.deleteAll();
        // Reset sqlite_sequence counters for consistent autoincrement IDs
        try { jdbcTemplate.execute("DELETE FROM sqlite_sequence WHERE name='documents'"); } catch (Exception e) { /* ignore */ }
        try { jdbcTemplate.execute("DELETE FROM sqlite_sequence WHERE name='uniform_orders'"); } catch (Exception e) { /* ignore */ }
        try { jdbcTemplate.execute("DELETE FROM sqlite_sequence WHERE name='activity_log'"); } catch (Exception e) { /* ignore */ }
    }

    @Test
    void testGetActivity_whenAdmin_returnsActivityLogEntries() throws Exception {
        mockMvc.perform(get("/api/activity")
                .header("Authorization", "Bearer token:admin:demo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activity").isArray());

        List<ActivityLog> activities = activityLogRepository.findAll();
        assertTrue(activities.isEmpty());
    }

    @Test
    void testCancelDocument_logsActivity() throws Exception {
        mockMvc.perform(post("/api/documents/1/cancel")
                .header("Authorization", "Bearer token:admin:demo"))
                .andExpect(status().isOk());

        List<ActivityLog> activities = activityLogRepository.findAll();
        assertFalse(activities.isEmpty(), "Activity should be logged when document is cancelled");
        assertEquals("staff", activities.get(0).getActor());
        assertEquals("cancelled document record", activities.get(0).getAction());
        assertEquals("document", activities.get(0).getEntity());
    }

    @Test
    void testCancelUniformLogsActivity() throws Exception {
        mockMvc.perform(post("/api/uniforms/1/cancel")
                .header("Authorization", "Bearer token:custodian:demo"))
                .andExpect(status().isOk());

        List<ActivityLog> activities = activityLogRepository.findAll();
        assertFalse(activities.isEmpty(), "Activity should be logged when uniform is cancelled");
        boolean found = activities.stream()
                .anyMatch(a -> "cancelled uniform order".equals(a.getAction()) && "uniform".equals(a.getEntity()));
        assertTrue(found, "Activity should log cancelled uniform order");
    }

    @Test
    void testPatchDocumentLogsStatusChange() throws Exception {
        mockMvc.perform(patch("/api/documents/1")
                .header("Authorization", "Bearer token:admin:demo")
                .contentType("application/json")
                .content("{\"status\": \"cancelled\", \"docType\": \"COR\"}"))
                .andExpect(status().isOk());

        List<ActivityLog> activities = activityLogRepository.findAll();
        assertFalse(activities.isEmpty(), "Activity should be logged when document status changes");
        boolean statusChanged = activities.stream()
                .anyMatch(a -> "marked document cancelled".equals(a.getAction()) && "document".equals(a.getEntity()));
        assertTrue(statusChanged, "Activity should log status change");
    }

    @Test
    void testPatchUniformLogsChange() throws Exception {
        mockMvc.perform(patch("/api/uniforms/1")
                .header("Authorization", "Bearer token:admin:demo")
                .contentType("application/json")
                .content("{\"status\": \"cancelled\"}"))
                .andExpect(status().isOk());

        List<ActivityLog> activities = activityLogRepository.findAll();
        assertFalse(activities.isEmpty(), "Activity should be logged when uniform changes");
        boolean changed = activities.stream()
                .anyMatch(a -> "marked uniform cancelled".equals(a.getAction()) || "tailoring cancelled".equals(a.getAction()));
        assertTrue(changed, "Activity should log uniform change");
    }

    @Test
    void testCreateStudentLogsActivity() throws Exception {
        mockMvc.perform(post("/api/students")
                .header("Authorization", "Bearer token:admin:demo")
                .contentType("application/json")
                .content("{\"studentNo\": \"2024-00500\", \"fullName\": \"Test Student\", \"program\": \"BSIT\", \"yearLevel\": \"1st Year\", \"section\": \"A\", \"email\": \"test@campus.edu\"}"))
                .andExpect(status().isCreated());

        List<ActivityLog> activities = activityLogRepository.findAll();
        assertFalse(activities.isEmpty(), "Activity should be logged when student is created");
        boolean addedStudent = activities.stream()
                .anyMatch(a -> "added student".equals(a.getAction()) && "student".equals(a.getEntity()));
        assertTrue(addedStudent, "Activity should log student creation");
    }
}