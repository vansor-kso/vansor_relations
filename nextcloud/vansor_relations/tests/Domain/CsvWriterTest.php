<?php
declare(strict_types=1);

use OCA\VansorRelations\Domain\CsvWriter;

return [
    'CSV prevents formulas after whitespace and preserves quoting' => static function (): void {
        foreach (['=WEBSERVICE("https://example.invalid")', "\t+1", ' @sum(1)', '-1+2'] as $value) {
            check(str_starts_with(CsvWriter::safeCell($value), "'"), 'Unsafe spreadsheet formula survived.');
        }
        $csv = CsvWriter::render([record(['name' => "Text, quote \" and newline\n", 'data' => ['description' => '=1+2']])]);
        $stream = fopen('php://temp', 'w+');
        fwrite($stream, $csv);
        rewind($stream);
        fgetcsv($stream, null, ',', '"', '');
        $row = fgetcsv($stream, null, ',', '"', '');
        fclose($stream);
        check($row[2] === "Text, quote \" and newline\n", 'CSV quoting corrupted text.');
        check(end($row) === "'=1+2", 'Formula neutralization missing in exported cell.');
    },
];
