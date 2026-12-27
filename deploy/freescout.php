<?php
// Run from the FreeScout application root. Only selected mail fields cross the pipe.
ini_set('display_errors', '0');
ini_set('log_errors', '0');
function emitRow($record) {
    echo json_encode($record, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE), "\n";
}
try {
    require 'vendor/autoload.php';
    if (is_file('.env')) {
        (new Dotenv\Dotenv(getcwd()))->load();
    }
    $prefix = getenv('DB_TABLE_PREFIX') ?: '';
    if (!preg_match('/^[A-Za-z0-9_]*$/D', $prefix)) throw new Exception();
    $dsn = 'mysql:host='.(getenv('DB_HOST') ?: '127.0.0.1').';port='.(getenv('DB_PORT') ?: '3306')
        .';dbname='.getenv('DB_DATABASE').';charset=utf8mb4';
    if (getenv('DB_SOCKET')) $dsn .= ';unix_socket='.getenv('DB_SOCKET');
    $db = new PDO($dsn, getenv('DB_USERNAME'), getenv('DB_PASSWORD'), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::MYSQL_ATTR_USE_BUFFERED_QUERY => false,
    ]);
    $db->exec("SET time_zone = '+00:00'");
    $db->exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    $db->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    $counts = ['case'=>0,'message'=>0,'file'=>0];
    $eligible = "c.type = 1 AND c.state IN (1,2) AND c.status IN (1,2,3,4)";
    $eligible .= " AND EXISTS (SELECT 1 FROM {$prefix}mailboxes bx WHERE bx.id=c.mailbox_id)";
    $threads = "t.type IN (1,2,3) AND t.state IN (1,2,4)";
    $removed = $db->query("SHOW COLUMNS FROM {$prefix}attachments LIKE 'removed_from_draft'")->fetchAll();
    $files = $removed ? 'AND a.removed_from_draft = 0' : '';
    $excluded = $db->query("SELECT COUNT(*) FROM {$prefix}conversations c WHERE NOT ($eligible)")->fetchAll(PDO::FETCH_COLUMN)[0];
    $queries = [
        'case' => "SELECT c.id,c.number,c.subject,c.customer_email AS customer,c.status,c.state,
            m.email AS mailbox,m.name AS label,UNIX_TIMESTAMP(COALESCE(c.last_reply_at,c.updated_at,c.created_at)) AS stamp
            FROM {$prefix}conversations c JOIN {$prefix}mailboxes m ON c.mailbox_id=m.id WHERE $eligible",
        'message' => "SELECT t.id,t.conversation_id AS parent,t.type,t.state,t.`from` AS sender,t.body,t.message_id AS mid,
            UNIX_TIMESTAMP(t.created_at) AS stamp
            FROM {$prefix}threads t JOIN {$prefix}conversations c ON c.id=t.conversation_id WHERE $eligible AND $threads",
        'file' => "SELECT a.id,a.thread_id AS parent,a.file_name AS name,a.file_dir AS dir,a.size
            FROM {$prefix}attachments a JOIN {$prefix}threads t ON t.id=a.thread_id
            JOIN {$prefix}conversations c ON c.id=t.conversation_id WHERE $eligible AND $threads $files"
    ];
    $root = realpath('storage/app/attachment');
    if (($argv[1] ?? '') === 'check') {
        // Validate the export projections without returning any mail or filenames.
        $totals = ['excluded'=>(int)$excluded];
        $reasons = $db->query("SELECT
            SUM(CASE WHEN c.state=3 THEN 1 ELSE 0 END) AS deleted,
            SUM(CASE WHEN c.state<>3 AND c.type<>1 THEN 1 ELSE 0 END) AS non_email,
            SUM(CASE WHEN c.state<>3 AND c.type=1 THEN 1 ELSE 0 END) AS unsupported
            FROM {$prefix}conversations c WHERE NOT ($eligible)")->fetchAll(PDO::FETCH_ASSOC)[0];
        $totals['reasons'] = array_map('intval', $reasons);
        foreach ($queries as $kind=>$sql) {
            $fields = 'COUNT(*) AS total';
            if ($kind === 'message') $fields .= ',SUM(OCTET_LENGTH(body)) AS body_bytes,SUM(type=3) AS notes,SUM(state<>2) AS drafts';
            if ($kind === 'file') $fields .= ',SUM(size) AS attachment_bytes,SUM(size>33554432) AS oversized';
            $stats = $db->query("SELECT $fields FROM ($sql) AS eligible")->fetchAll(PDO::FETCH_ASSOC)[0];
            $totals[$kind] = array_map('intval', $stats);
        }
        $totals['unavailable'] = 0;
        foreach ($db->query($queries['file'], PDO::FETCH_ASSOC) as $row) {
            if (!availableFile($root, $row)) $totals['unavailable']++;
        }
        $db->exec('ROLLBACK');
        emitRow($totals);
        exit(0);
    }
    if (($argv[1] ?? '') !== 'export') throw new Exception();
    emitRow(['format'=>'logios-freescout-1','excluded'=>(int)$excluded]);
    foreach ($queries as $kind=>$sql) {
        foreach ($db->query($sql, PDO::FETCH_ASSOC) as $row) {
            if ($kind === 'file') {
                $path = availableFile($root, $row);
                unset($row['dir']);
                $bytes = $path ? file_get_contents($path) : false;
                $row['data'] = $bytes === false ? null : base64_encode($bytes);
                unset($bytes);
            }
            emitRow(['kind'=>$kind]+$row);
            $counts[$kind]++;
        }
    }
    $db->exec('ROLLBACK');
    emitRow(['end'=>$counts]);
} catch (Throwable $e) {
    fwrite(STDERR, "FreeScout read failed. Check the app directory, database connection and schema.\n");
    exit(1);
}

function availableFile($root, $row) {
    $path = $root ? realpath($root.'/'.$row['dir'].$row['name']) : false;
    return $path && strpos($path,$root.'/') === 0 && is_file($path) && is_readable($path)
        && filesize($path) <= 32*1024*1024 && filesize($path) === (int)$row['size'] ? $path : false;
}
