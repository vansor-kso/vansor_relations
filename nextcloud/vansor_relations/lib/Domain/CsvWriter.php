<?php
declare(strict_types=1);

namespace OCA\VansorRelations\Domain;

/** Produces RFC-compatible CSV with spreadsheet formula injection protection. */
final class CsvWriter {
    private const COLUMNS = ['id', 'kind', 'name', 'roles', 'status', 'priority', 'ownerName', 'email', 'phone', 'website', 'country', 'city', 'latitude', 'longitude', 'tags', 'description'];

    public static function render(array $records): string {
        $stream = fopen('php://temp', 'w+');
        fputcsv($stream, self::COLUMNS, ',', '"', '', "\r\n");
        foreach ($records as $record) {
            $row = [];
            foreach (self::COLUMNS as $column) {
                $value = $record[$column] ?? $record['data'][$column] ?? '';
                $value = is_array($value) ? implode('; ', $value) : (string)$value;
                $row[] = self::safeCell($value);
            }
            fputcsv($stream, $row, ',', '"', '', "\r\n");
        }
        rewind($stream);
        $csv = stream_get_contents($stream);
        fclose($stream);
        return $csv;
    }

    public static function safeCell(string $value): string {
        // Leading whitespace can hide spreadsheet formula prefixes.
        return preg_match('/^[\x00-\x20]*[=+@\-]/u', $value) === 1 ? "'" . $value : $value;
    }
}
