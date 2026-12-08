<?php
declare(strict_types=1);
/** @var array $_ */
$config = $_['config'];
?>
<div id="app" data-vansor-config="<?php p(json_encode($config, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)); ?>">
    <div role="status" style="padding: 32px;">Loading Relations…</div>
</div>
