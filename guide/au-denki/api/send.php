<?php
declare(strict_types=1);

function respond(int $status, bool $ok, string $message = ''): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    header('Cache-Control: no-store');
    echo json_encode(['ok' => $ok, 'message' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

function field(string $key): string
{
    $value = $_POST[$key] ?? '';
    if (!is_string($value) || !preg_match('//u', $value)) {
        return '';
    }
    return trim(preg_replace('/[\r\n\0]+/u', ' ', $value) ?? '');
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405, false);
}

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$host = parse_url('http://' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_HOST);
if ($origin !== '' && (!$host || strcasecmp((string) parse_url($origin, PHP_URL_HOST), $host) !== 0)) {
    respond(403, false, '送信元を確認できませんでした。');
}

if (field('website') !== '') {
    respond(200, true);
}

$procedures = [
    'new' => '新居で初めて申し込む',
    'continue' => '引越し先でも継続する',
    'unsure' => 'わからない・相談したい',
];
$procedure = $procedures[field('procedure')] ?? '';
$formType = field('form_type');
$isCallback = $formType === 'callback';
$isArea = $formType === 'area';
$preferredTime = field('preferred_time');
$postal = field('postal');
$address = field('address');
$startDate = field('start_date');
$internet = field('internet') === 'yes' ? '希望する' : '希望しない';
$name = field('name');
$phone = str_replace([' ', '(', ')', '-'], '', field('tel'));

if (!in_array($formType, ['', 'callback', 'area'], true) || !preg_match('/^.{1,50}$/uD', $name) ||
    !preg_match('/^0[0-9]{9,10}$/D', $phone) || field('consent') !== 'yes') {
    respond(422, false, '必須項目の入力内容をご確認ください。');
}

if ($isCallback || $isArea) {
    $times = ['いつでも', '10:00〜12:00', '12:00〜15:00', '15:00〜18:00', '18:00〜20:00'];
    if (!in_array($preferredTime, $times, true)) {
        respond(422, false, 'ご希望の連絡時間帯をご確認ください。');
    }
}

if (!$isCallback && (!preg_match('/^[0-9]{3}-?[0-9]{4}$/D', $postal) ||
    !preg_match('/^.{1,200}$/uD', $address))) {
    respond(422, false, '新居の郵便番号と住所をご確認ください。');
}

if (!$isCallback && !$isArea && $procedure === '') {
    respond(422, false, 'ご相談内容をご確認ください。');
}

if (!$isCallback && !$isArea && $startDate !== '' &&
    (!preg_match('/^([0-9]{4})-([0-9]{2})-([0-9]{2})$/D', $startDate, $date) ||
     !checkdate((int) $date[2], (int) $date[3], (int) $date[1]))) {
    respond(422, false, '利用開始希望日をご確認ください。');
}

$to = getenv('AU_DENKI_MAIL_TO');
$from = getenv('AU_DENKI_MAIL_FROM');
if (!filter_var($to, FILTER_VALIDATE_EMAIL) || !filter_var($from, FILTER_VALIDATE_EMAIL)) {
    respond(503, false, '現在、WEBでの相談受付をご利用いただけません。');
}

session_name('au_denki_consult');
session_set_cookie_params([
    'path' => '/guide/au-denki/',
    'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
    'httponly' => true,
    'samesite' => 'Lax',
]);
if (!session_start()) {
    respond(503, false, '送信を開始できませんでした。時間をおいて再度お試しください。');
}
if (time() - (int) ($_SESSION['last_submit'] ?? 0) < 10) {
    respond(429, false, '続けて送信する場合は、少し時間をおいてからお試しください。');
}

$inquiry = $isCallback ? '電話相談予約' : ($isArea ? '提供エリア確認' : '引越し相談受付');
$body = "auでんき引越し相談窓口にお問い合わせがありました。\n\n";
if ($isCallback) {
    $body .= "ご希望の連絡時間帯　$preferredTime\n";
} elseif ($isArea) {
    $body .= "郵便番号　$postal\n新居の住所　$address\nご希望の連絡時間帯　$preferredTime\n";
} else {
    $body .= "ご相談内容　$procedure\n郵便番号　$postal\n新居の住所　$address\n" .
        "利用開始希望日　" . ($startDate ?: '未指定') . "\nネットの相談　$internet\n";
}
$body .= "お名前　$name\n電話番号　$phone\n個人情報の取扱い　同意済み\n";

foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'gad_source', 'gad_campaignid', 'gclid', 'gbraid', 'wbraid', 'yclid', 'msclkid'] as $key) {
    $value = field($key);
    if ($value !== '' && strlen($value) <= 1500) {
        $body .= "$key = $value\n";
    }
}

$subject = '=?UTF-8?B?' . base64_encode('【auでんき】' . $inquiry) . '?=';
$headers = [
    'From' => $from,
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/plain; charset=UTF-8',
    'Content-Transfer-Encoding' => 'base64',
];
if (!mail($to, $subject, chunk_split(base64_encode($body), 76, "\r\n"), $headers)) {
    respond(503, false, '送信できませんでした。時間をおいて再度お試しください。');
}

$_SESSION['last_submit'] = time();
session_write_close();
respond(200, true);
