package com.campusflow.model;

public class ActivityLog {
    private long id;
    private String actor;
    private String action;
    private String entity;
    private String entityId;
    private String detail;
    private String createdAt;

    public ActivityLog() {}

    public ActivityLog(String actor, String action, String entity, String entityId, String detail, String createdAt) {
        this.actor = actor;
        this.action = action;
        this.entity = entity;
        this.entityId = entityId;
        this.detail = detail;
        this.createdAt = createdAt;
    }

    public long getId() { return id; }
    public void setId(long id) { this.id = id; }

    public String getActor() { return actor; }
    public void setActor(String actor) { this.actor = actor; }

    public String getAction() { return action; }
    public void setAction(String action) { this.action = action; }

    public String getEntity() { return entity; }
    public void setEntity(String entity) { this.entity = entity; }

    public String getEntityId() { return entityId; }
    public void setEntityId(String entityId) { this.entityId = entityId; }

    public String getDetail() { return detail; }
    public void setDetail(String detail) { this.detail = detail; }

    public String getCreatedAt() { return createdAt; }
    public void setCreatedAt(String createdAt) { this.createdAt = createdAt; }

    @Override
    public String toString() {
        return "ActivityLog{" +
                "id=" + id +
                ", actor='" + actor + '\'' +
                ", action='" + action + '\'' +
                ", entity='" + entity + '\'' +
                ", entityId='" + entityId + '\'' +
                ", detail='" + detail + '\'' +
                ", createdAt='" + createdAt + '\'' +
                '}';
    }
}