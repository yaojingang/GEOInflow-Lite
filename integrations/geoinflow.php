<?php
// GEOInflow Lite：放在网站入口文件（如 index.php）最前面，只上报机器人请求
register_shutdown_function(function () {
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    if (!preg_match('/__BOTS__/i', $ua) || !function_exists('curl_init')) return;
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); // 先把页面返回给来访者
    $c = curl_init('__BASE__/b?k=__KEY__&n=PHP');
    curl_setopt_array($c, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT_MS => 500, CURLOPT_TIMEOUT_MS => 1200, CURLOPT_POSTFIELDS => json_encode([[
        'ts' => (int) round(microtime(true) * 1000), 'ip' => $_SERVER['REMOTE_ADDR'] ?? '', 'xff' => $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '', 'ua' => $ua, 'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
        'host' => $_SERVER['HTTP_HOST'] ?? '', 'path' => $_SERVER['REQUEST_URI'] ?? '/', 'status' => http_response_code() ?: 200, 'bytes' => 0, 'ref' => $_SERVER['HTTP_REFERER'] ?? '',
    ]], JSON_INVALID_UTF8_SUBSTITUTE)]);
    curl_exec($c); curl_close($c);
});
