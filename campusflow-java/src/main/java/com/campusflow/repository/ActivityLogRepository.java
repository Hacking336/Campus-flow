package com.campusflow.repository;

import com.campusflow.model.ActivityLog;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Map;

@Repository
public class ActivityLogRepository {

    private final JdbcTemplate jdbcTemplate;

    public ActivityLogRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public void deleteAll() {
        jdbcTemplate.update("DELETE FROM activity_log");
    }

    public List<ActivityLog> findAll() {
        String sql = "SELECT id, actor, action, entity, entity_id, detail, created_at FROM activity_log ORDER BY id DESC";
        return jdbcTemplate.query(sql, (rs, rowNum) -> {
            ActivityLog log = new ActivityLog();
            log.setId(rs.getLong("id"));
            log.setActor(rs.getString("actor"));
            log.setAction(rs.getString("action"));
            log.setEntity(rs.getString("entity"));
            log.setEntityId(rs.getString("entity_id"));
            log.setDetail(rs.getString("detail"));
            log.setCreatedAt(rs.getString("created_at"));
            return log;
        });
    }

    public List<ActivityLog> findByEntity(String entity) {
        String sql = "SELECT id, actor, action, entity, entity_id, detail, created_at FROM activity_log WHERE entity = ? ORDER BY id DESC";
        return jdbcTemplate.query(sql, new Object[]{entity}, (rs, rowNum) -> {
            ActivityLog log = new ActivityLog();
            log.setId(rs.getLong("id"));
            log.setActor(rs.getString("actor"));
            log.setAction(rs.getString("action"));
            log.setEntity(rs.getString("entity"));
            log.setEntityId(rs.getString("entity_id"));
            log.setDetail(rs.getString("detail"));
            log.setCreatedAt(rs.getString("created_at"));
            return log;
        });
    }

    public List<ActivityLog> findByActor(String actor) {
        String sql = "SELECT id, actor, action, entity, entity_id, detail, created_at FROM activity_log WHERE actor = ? ORDER BY id DESC";
        return jdbcTemplate.query(sql, new Object[]{actor}, (rs, rowNum) -> {
            ActivityLog log = new ActivityLog();
            log.setId(rs.getLong("id"));
            log.setActor(rs.getString("actor"));
            log.setAction(rs.getString("action"));
            log.setEntity(rs.getString("entity"));
            log.setEntityId(rs.getString("entity_id"));
            log.setDetail(rs.getString("detail"));
            log.setCreatedAt(rs.getString("created_at"));
            return log;
        });
    }
}