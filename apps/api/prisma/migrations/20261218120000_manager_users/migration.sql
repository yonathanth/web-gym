INSERT INTO role_permissions (role_id, permission)
SELECT id, 'users.manage' FROM roles WHERE name = 'Manager' AND is_system
ON CONFLICT DO NOTHING;
