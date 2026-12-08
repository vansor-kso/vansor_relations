<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Migration;

use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Initial portable schema; future changes must use new migration classes. */
final class Version000100Date20261207000000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, \Closure $schemaClosure, array $options): ?ISchemaWrapper {
        $schema = $schemaClosure();
        if (!$schema->hasTable('vr_workspaces')) {
            $table = $schema->createTable('vr_workspaces');
            $table->addColumn('id', Types::STRING, ['length' => 64, 'notnull' => true]);
            $table->addColumn('name', Types::STRING, ['length' => 150, 'notnull' => true]);
            $table->addColumn('settings_json', Types::TEXT, ['notnull' => true]);
            $table->addColumn('revision', Types::INTEGER, ['notnull' => true, 'default' => 1]);
            $table->addColumn('created_at', Types::STRING, ['length' => 32, 'notnull' => true]);
            $table->setPrimaryKey(['id']);
        }
        if (!$schema->hasTable('vr_members')) {
            $table = $schema->createTable('vr_members');
            $table->addColumn('workspace_id', Types::STRING, ['length' => 64, 'notnull' => true]);
            $table->addColumn('user_id', Types::STRING, ['length' => 64, 'notnull' => true]);
            $table->addColumn('role', Types::STRING, ['length' => 16, 'notnull' => true]);
            $table->setPrimaryKey(['workspace_id', 'user_id']);
            $table->addIndex(['user_id'], 'vr_member_user');
        }
        if (!$schema->hasTable('vr_records')) {
            $table = $schema->createTable('vr_records');
            foreach (['id' => 64, 'workspace_id' => 64, 'kind' => 32, 'name' => 255, 'status' => 32, 'priority' => 16, 'owner_id' => 64, 'visibility' => 16, 'created_at' => 32, 'updated_at' => 32] as $name => $length) {
                $table->addColumn($name, Types::STRING, ['length' => $length, 'notnull' => true]);
            }
            foreach (['roles_json', 'tags_json', 'allowed_json', 'data_json', 'search_text'] as $name) {
                $table->addColumn($name, Types::TEXT, ['notnull' => true]);
            }
            $table->addColumn('revision', Types::INTEGER, ['notnull' => true, 'default' => 1]);
            $table->addColumn('deleted_at', Types::STRING, ['length' => 32, 'notnull' => false]);
            $table->setPrimaryKey(['id']);
            $table->addIndex(['workspace_id', 'kind', 'deleted_at'], 'vr_record_workspace_kind');
            $table->addIndex(['workspace_id', 'owner_id'], 'vr_record_owner');
            $table->addIndex(['workspace_id', 'updated_at'], 'vr_record_updated');
        }
        if (!$schema->hasTable('vr_access')) {
            $table = $schema->createTable('vr_access');
            $table->addColumn('record_id', Types::STRING, ['length' => 64, 'notnull' => true]);
            $table->addColumn('user_id', Types::STRING, ['length' => 64, 'notnull' => true]);
            $table->setPrimaryKey(['record_id', 'user_id']);
            $table->addIndex(['user_id'], 'vr_access_user');
        }
        if (!$schema->hasTable('vr_references')) {
            $table = $schema->createTable('vr_references');
            foreach (['workspace_id', 'source_id', 'target_id', 'field_name'] as $name) {
                $table->addColumn($name, Types::STRING, ['length' => 64, 'notnull' => true]);
            }
            $table->setPrimaryKey(['source_id', 'target_id', 'field_name']);
            $table->addIndex(['workspace_id', 'target_id'], 'vr_reference_target');
        }
        if (!$schema->hasTable('vr_audit')) {
            $table = $schema->createTable('vr_audit');
            foreach (['id' => 64, 'workspace_id' => 64, 'action' => 32, 'actor_id' => 64, 'created_at' => 32] as $name => $length) {
                $table->addColumn($name, Types::STRING, ['length' => $length, 'notnull' => true]);
            }
            $table->addColumn('record_id', Types::STRING, ['length' => 64, 'notnull' => false]);
            $table->addColumn('changes_json', Types::TEXT, ['notnull' => true]);
            $table->setPrimaryKey(['id']);
            $table->addIndex(['workspace_id', 'created_at'], 'vr_audit_workspace_time');
            $table->addIndex(['record_id'], 'vr_audit_record');
        }
        return $schema;
    }
}
