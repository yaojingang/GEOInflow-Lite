<?php
/**
 * Plugin Name: GEOInflow Lite
 * Description: 在 WordPress 中统计真人访客与 AI 爬虫
 * Version: 1.0.0
 * License: MIT
 */
if (!defined('ABSPATH')) exit;

// 从统计后台下载的插件已填好这三项，也可以在「设置 · GEOInflow Lite」中修改
const GEOINFLOW_DEFAULTS = ['geoinflow_url' => '__URL__', 'geoinflow_site' => '__SITE__', 'geoinflow_key' => '__KEY__'];
function geoinflow_opt($k) { $v = get_option($k, '') ?: GEOINFLOW_DEFAULTS[$k]; return strpos($v, '__') === 0 ? '' : $v; }

add_action('admin_init', function () {
    register_setting('geoinflow', 'geoinflow_url', ['sanitize_callback' => fn($v) => untrailingslashit(esc_url_raw(trim((string) $v)))]);
    register_setting('geoinflow', 'geoinflow_site', ['sanitize_callback' => fn($v) => preg_replace('/[^\w-]/', '', (string) $v)]);
    register_setting('geoinflow', 'geoinflow_key', ['sanitize_callback' => fn($v) => preg_replace('/[^\w-]/', '', (string) $v)]);
});
add_action('admin_menu', fn() => add_options_page('GEOInflow Lite', 'GEOInflow Lite', 'manage_options', 'geoinflow', function () { ?>
    <div class="wrap"><h1>GEOInflow Lite</h1><form method="post" action="options.php"><?php settings_fields('geoinflow'); ?>
    <table class="form-table"><?php foreach (['geoinflow_url' => '统计服务地址', 'geoinflow_site' => '站点编号', 'geoinflow_key' => '接收密钥'] as $k => $t) : ?>
    <tr><th><label for="<?php echo esc_attr($k); ?>"><?php echo esc_html($t); ?></label></th><td><input class="regular-text" id="<?php echo esc_attr($k); ?>" name="<?php echo esc_attr($k); ?>" value="<?php echo esc_attr(geoinflow_opt($k)); ?>"></td></tr>
    <?php endforeach; ?></table><?php submit_button(); ?></form></div>
<?php }));

// 真人：输出网页脚本，登录的管理员不计入
add_action('wp_head', function () {
    $u = geoinflow_opt('geoinflow_url'); $s = geoinflow_opt('geoinflow_site');
    if ($u && $s && !current_user_can('edit_posts')) printf('<script defer src="%s"></script>' . "\n", esc_url($u . '/t.js?s=' . $s));
});
// 爬虫：页面输出完成后上报，不影响访问速度
add_action('shutdown', function () {
    $u = geoinflow_opt('geoinflow_url'); $k = geoinflow_opt('geoinflow_key'); $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';
    if (!$u || !$k || is_admin() || wp_doing_cron() || !preg_match('/__BOTS__/i', $ua)) return;
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    wp_remote_post($u . '/b?n=WordPress&k=' . rawurlencode($k), ['blocking' => false, 'timeout' => 1, 'body' => wp_json_encode([[
        'ts' => (int) round(microtime(true) * 1000), 'ip' => $_SERVER['REMOTE_ADDR'] ?? '', 'xff' => $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '', 'ua' => $ua, 'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
        'host' => $_SERVER['HTTP_HOST'] ?? '', 'path' => $_SERVER['REQUEST_URI'] ?? '/', 'status' => http_response_code() ?: 200, 'bytes' => 0, 'ref' => $_SERVER['HTTP_REFERER'] ?? '',
    ]])]);
});
