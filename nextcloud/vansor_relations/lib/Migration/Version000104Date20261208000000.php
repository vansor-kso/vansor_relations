<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Migration;

use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Add principal grants without rewriting individual membership or record permissions. */
final class Version000104Date20261208000000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, \Closure $schemaClosure, array $options): ?ISchemaWrapper {
        $schema = $schemaClosure();
        if (!$schema->hasTable('vr_workspace_grants')) {
            $table = $schema->createTable('vr_workspace_grants');
            foreach (['id' => 64, 'workspace_id' => 64, 'principal_type' => 16, 'principal_id' => 255, 'role' => 16] as $name => $length) {
                $table->addColumn($name, Types::STRING, ['length' => $length, 'notnull' => true]);
            }
            $table->setPrimaryKey(['id']);
            $table->addUniqueIndex(['workspace_id', 'principal_type', 'principal_id'], 'vr_grant_unique');
            $table->addIndex(['principal_type', 'principal_id'], 'vr_grant_principal');
        }
        return $schema;
    }
}
