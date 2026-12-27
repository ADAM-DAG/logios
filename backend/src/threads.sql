SELECT t.thread_id AS id, t.title, t.payload_json AS payload, t.created_at AS createdAt,
                t.updated_at AS updatedAt, p.title AS project, p.workspace_root AS root,
                (SELECT r.status FROM orchestration_v2_projection_runs r
                  WHERE r.thread_id = t.thread_id ORDER BY r.ordinal DESC LIMIT 1) AS runStatus
           FROM orchestration_v2_projection_threads t
           LEFT JOIN projection_projects p ON p.project_id = t.project_id
          WHERE t.deleted_at IS NULL AND t.archived_at IS NULL
