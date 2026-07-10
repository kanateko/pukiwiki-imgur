<?php
declare(strict_types=1);

/**
 * imgurのメディアを表示するプラグイン (PHP 8.2+)
 *
 * @version 1.1.0
 * @author kanateko
 * @link https://jpngamerswiki.com/?f51cd63681
 * @license https://www.gnu.org/licenses/gpl-3.0.html GPLv3
 */

// PukiWiki Plugin Entry Points ------------------------------------------------

function plugin_imgur_convert(mixed ...$args): string
{
    $plugin = new ImgurPlugin();
    return $plugin->render(false, ...$args);
}

function plugin_imgur_inline(mixed ...$args): string
{
    $plugin = new ImgurPlugin();
    return $plugin->render(true, ...$args);
}

function plugin_imgur_action(): array
{
    $plugin = new ImgurPlugin();
    return $plugin->actionDetect();
}

// Main Plugin Class -----------------------------------------------------------

class ImgurPlugin
{
    private static bool $assetsLoaded = false;
    private static int $modalCounter = 0;

    /**
     * Render the plugin content
     */
    public function render(bool $isInline, mixed ...$args): string
    {
        $errors = [
            'id'  => '#imgur Error: imgurのハッシュが指定されていません。',
            'arg' => '#imgur Error: 引数の形式が正しくありません。',
            'ext' => '#imgur Error: 未対応の拡張子です。',
        ];

        if ($args === []) return $errors['id'];

        $hashOrId = trim((string)array_shift($args));
        $parsed = $this->parseMediaReference($hashOrId);
        if ($parsed['status'] !== 'ok') return $errors[$parsed['error'] ?? 'arg'];

        $mediaId = $parsed['mediaId'];
        $extension = $parsed['extension'] ?? '';
        $mediaType = $parsed['mediaType'] ?? '';
        $autoDetected = $parsed['autoDetected'] ?? false;
        $isAlbum = ($parsed['referenceType'] ?? '') === 'album';

        // gifv should be treated as mp4 video
        if ($mediaType === 'gifv') {
            $extension = 'mp4';
            $mediaType = 'video';
        }

        $options = [
            'dimensions' => [],
            'alignment' => null,
            'classes' => [],
            'disableLink' => false,
            'caption' => null,
        ];

        foreach ($args as $arg) {
            $arg = trim((string)$arg);
            if ($arg === '') continue;

            if (in_array($arg, ['left', 'center', 'right'], true)) {
                $options['alignment'] = $arg;
                continue;
            }

            if (preg_match('/^(?:(\d+)(px|%)?)?x(?:(\d+)(px|%)?)?$/i', $arg, $m)) {
                if (isset($m[1]) && $m[1] !== '') $options['dimensions']['width'] = $m[1] . ($m[2] ?: 'px');
                if (isset($m[3]) && $m[3] !== '') $options['dimensions']['height'] = $m[3] . ($m[4] ?: 'px');
                continue;
            }

            if (preg_match('/^(width|height)=(\d+)(px|%)?$/i', $arg, $m)) {
                $options['dimensions'][strtolower($m[1])] = $m[2] . ($m[3] ?: 'px');
                continue;
            }

            if (strcasecmp($arg, 'nolink') === 0) {
                $options['disableLink'] = true;
                continue;
            }

            if (preg_match('/^class=(.+)$/i', $arg, $m)) {
                foreach (preg_split('/\s+/', trim($m[1])) as $c) if ($c !== '') $options['classes'][] = $c;
                continue;
            }

            if (strncasecmp($arg, 'cap=', 4) === 0) {
                $options['caption'] = trim(substr($arg, 4));
                continue;
            }

            return $errors['arg'];
        }

        $mediaStyles = [];
        foreach ($options['dimensions'] as $prop => $val) $mediaStyles[] = "$prop:$val";
        $mediaStyleString = implode(';', $mediaStyles);

        $containerStyles = [];
        if (!$isInline) $containerStyles[] = 'margin-bottom:24px';
        if ($options['alignment']) $containerStyles[] = 'text-align:' . $options['alignment'];
        $containerStyleString = implode(';', $containerStyles);

        $encodedId = rawurlencode($mediaId);
        $content = '';
        $assets = $this->loadAssets();
        
        $uniqueId = 'plugin-imgur-' . uniqid();
        $jsConfig = [
            'containerId' => $uniqueId,
            'mediaId' => $mediaId,
            'encodedId' => $encodedId,
            'inline' => $isInline,
            'album' => $isAlbum,
            'disableLink' => $options['disableLink'],
            'caption' => $options['caption'],
        ];
        if ($mediaStyleString !== '') $jsConfig['mediaStyle'] = $mediaStyleString;
        if ($options['classes'] !== []) $jsConfig['mediaClasses'] = implode(' ', $options['classes']);

        if ($isAlbum || $autoDetected) {
            if (!$isAlbum && !$options['disableLink']) $jsConfig['modalId'] = $this->nextModalId();
            
            $configJson = json_encode($jsConfig, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $content = '<span class="plugin-imgur-loading-icon" aria-hidden="true"></span><span data-plugin-imgur-media-slot="true"></span>';
            if (!$isAlbum && !$options['disableLink']) $content .= '<span data-plugin-imgur-modal-slot="true"></span>';
            $content .= "<script>window.pluginImgurQueue ??= []; window.pluginImgurQueue.push($configJson); if(window.pluginImgurInit) window.pluginImgurInit();</script>";
        } else {
            // Static Rendering
            $mediaUrl = "https://i.imgur.com/$encodedId.$extension";
            $escapedUrl = htmlspecialchars($mediaUrl, ENT_QUOTES | ENT_SUBSTITUTE);
            $styleAttr = $mediaStyleString ? ' style="' . htmlspecialchars($mediaStyleString) . '"' : '';
            $classAttr = $options['classes'] ? ' class="' . htmlspecialchars(implode(' ', $options['classes'])) . '"' : '';

            if ($mediaType === 'image') {
                $imgTag = sprintf('<img src="%s" alt="" loading="lazy"%s%s />', $escapedUrl, $styleAttr, $classAttr);
                if ($options['disableLink']) {
                    $content = $imgTag;
                } else {
                    $modalId = $this->nextModalId();
                    $content = sprintf('<a href="#" id="%s-trigger" class="plugin-imgur-modal-trigger" data-plugin-imgur-open="%s">%s</a>', $modalId, $modalId, $imgTag);
                    $modalMarkup = $this->buildModalMarkup($modalId, $mediaUrl);
                }
                if ($options['caption']) $content = $this->wrapWithCaption($content, $options['caption'], $isInline);
                if (isset($modalMarkup)) $content .= $modalMarkup;
            } else {
                $content = sprintf('<video src="%s" controls playsinline%s%s>Your browser does not support the video tag.</video>', $escapedUrl, $styleAttr, $classAttr);
            }
        }

        $tag = $isInline ? 'span' : 'div';
        $containerClasses = ['plugin-imgur', 'imgur-embed'];
        if ($isInline) $containerClasses[] = 'imgur-inline';
        if ($autoDetected || $isAlbum) $containerClasses[] = 'imgur-lazy';
        $classStr = implode(' ', $containerClasses);
        $styleAttr = $containerStyleString ? ' style="' . htmlspecialchars($containerStyleString) . '"' : '';
        $dataAttr = ($autoDetected || $isAlbum) ? ' data-plugin-imgur-lazy-container="true"' : '';

        $fullContent = $assets . '<' . $tag . ' id="' . $uniqueId . '" class="' . $classStr . '"' . $styleAttr . $dataAttr . '>' . $content . '</' . $tag . '>';
        return $fullContent;
    }

    /**
     * Action handler for media detection
     */
    public function actionDetect(): array
    {
        global $vars;
        $mediaId = isset($vars['id']) ? trim((string)$vars['id']) : '';
        if ($mediaId === '' || preg_match('/^[A-Za-z0-9_]+$/', $mediaId) !== 1) {
            header('HTTP/1.1 400 Bad Request');
            echo json_encode(['status' => 'error', 'reason' => 'invalid_id']);
            exit;
        }

        $mode = isset($vars['mode']) ? (string)$vars['mode'] : 'detect';
        $detected = $mode === 'album' ? $this->fetchAlbum($mediaId) : $this->detectMedia($mediaId);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($detected, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        exit;
    }

    private function loadAssets(): string
    {
        if (self::$assetsLoaded) return '';
        self::$assetsLoaded = true;

        $js  = '/* minified js here */';

        return '<script type="module">' . $js . '</script>';
    }

    private function nextModalId(): string
    {
        return 'plugin-imgur-modal-' . (++self::$modalCounter);
    }

    private function buildModalMarkup(string $modalId, string $mediaUrl): string
    {
        $escapedId = htmlspecialchars($modalId);
        $escapedUrl = htmlspecialchars($mediaUrl);

        return '<span id="' . $escapedId . '" class="plugin-imgur-modal" role="dialog" aria-modal="true" aria-hidden="true" style="display:none;">' .
               '<span class="plugin-imgur-modal__overlay" data-plugin-imgur-close="' . $escapedId . '" aria-hidden="true"></span>' .
               '<span class="plugin-imgur-modal__content" role="document">' .
               '<a href="#" class="plugin-imgur-modal__close" data-plugin-imgur-close="' . $escapedId . '" aria-label="Close" data-plugin-imgur-focus="true">&times;</a>' .
               '<img src="' . $escapedUrl . '" alt="" loading="lazy" class="plugin-imgur-modal__image" />' .
               '</span></span>';
    }

    private function wrapWithCaption(string $mediaMarkup, string $caption, bool $isInline): string
    {
        $inlineClass = $isInline ? ' plugin-imgur-media-wrapper--inline' : '';
        $escapedCaption = htmlspecialchars($caption);
        return '<span class="plugin-imgur-media-wrapper' . $inlineClass . '" data-plugin-imgur-has-caption="1">' .
               $mediaMarkup . '<span class="plugin-imgur-caption">' . $escapedCaption . '</span></span>';
    }

    private function parseMediaReference(string $reference): array
    {
        if (preg_match('/^(?P<id>[A-Za-z0-9_]+)\.(?P<ext>[A-Za-z0-9]+)$/', $reference, $m)) {
            $type = $this->resolveMediaType($m['ext']);
            return $type ? ['status' => 'ok', 'mediaId' => $m['id'], 'extension' => strtolower($m['ext']), 'mediaType' => $type] : ['status' => 'error', 'error' => 'ext'];
        }
        if (preg_match('/^[A-Za-z0-9_]+$/', $reference)) {
            return ['status' => 'ok', 'mediaId' => $reference, 'autoDetected' => true];
        }
        if (filter_var($reference, FILTER_VALIDATE_URL)) {
            $parts = parse_url($reference);
            $host = isset($parts['host']) ? strtolower($parts['host']) : '';
            if (preg_match('/(^|\.)imgur\.com$/', $host)) {
                $path = trim($parts['path'] ?? '', '/');
                $segments = explode('/', $path);

                if (count($segments) >= 2 && in_array(strtolower($segments[0]), ['a', 'gallery'], true)) {
                    $albumHash = $this->extractAlbumHash((string)end($segments));
                    if ($albumHash !== null) {
                        return [
                            'status' => 'ok',
                            'mediaId' => $albumHash,
                            'mediaType' => 'album',
                            'referenceType' => 'album',
                        ];
                    }
                }

                $filename = end($segments);
                if ($filename) return $this->parseMediaReference($filename);
            }
        }
        return ['status' => 'error', 'error' => 'arg'];
    }

    private function extractAlbumHash(string $slugOrHash): ?string
    {
        if (preg_match('/(?:^|-)([A-Za-z0-9_]+)$/', $slugOrHash, $matches) !== 1) {
            return null;
        }

        return $matches[1];
    }

    private function resolveMediaType(string $ext): string
    {
        $groups = ['image' => ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'avif'], 'video' => ['mp4', 'webm'], 'gifv' => ['gifv']];
        foreach ($groups as $type => $exts) if (in_array(strtolower($ext), $exts, true)) return $type;
        return '';
    }

    private function detectMedia(string $mediaId): array
    {
        $encodedId = rawurlencode($mediaId);
        $networkFailure = false;

        // Album hashes can also resolve to a CDN media URL, so detect albums first.
        $albumResult = $this->probeAlbum($encodedId);
        if ($albumResult === null) {
            $networkFailure = true;
        } elseif ($albumResult === true) {
            return ['status' => 'ok', 'mediaType' => 'album', 'albumHash' => $mediaId];
        }

        $order = ['video' => ['mp4', 'webm'], 'image' => ['jpg', 'png', 'gif', 'webp'], 'gifv' => ['gifv']];
        foreach ($order as $type => $exts) {
            foreach ($exts as $ext) {
                $res = $this->probeMedia($encodedId, $ext);
                if ($res === null) $networkFailure = true;
                elseif ($res === true) return ['status' => 'ok', 'extension' => $ext, 'mediaType' => $type];
            }
        }

        return ['status' => $networkFailure ? 'network_error' : 'not_found'];
    }

    private function probeAlbum(string $encodedId): ?bool
    {
        $url = "https://imgur.com/a/$encodedId/embed?pub=true";
        $context = stream_context_create(['http' => [
            'method' => 'HEAD',
            'ignore_errors' => true,
            'follow_location' => 0,
            'max_redirects' => 0,
            'timeout' => 5,
            'header' => "User-Agent: PukiWiki-Imgur-Plugin/1.1\r\n",
        ]]);
        $headers = @get_headers($url, false, $context);
        if (!$headers) return null;

        foreach ($headers as $header) {
            if (preg_match('/HTTP\/\d(?:\.\d)?\s+(\d{3})/', $header, $matches)) {
                $code = (int)$matches[1];
                if ($code >= 200 && $code < 300) return true;
                if ($code >= 300 && $code < 500) return false;
            }
        }

        return null;
    }

    private function fetchAlbum(string $albumHash): array
    {
        $encodedId = rawurlencode($albumHash);
        $url = "https://imgur.com/a/$encodedId/embed?pub=true";
        $context = stream_context_create(['http' => [
            'method' => 'GET',
            'ignore_errors' => true,
            'timeout' => 10,
            'header' => "User-Agent: PukiWiki-Imgur-Plugin/1.1\r\n",
        ]]);
        $html = @file_get_contents($url, false, $context);
        if ($html === false) return ['status' => 'network_error'];

        if (preg_match('/var\s+images\s*=\s*(\{"count":.*?\})\s*,\s*albumHash/s', $html, $matches) !== 1) {
            return ['status' => 'not_found'];
        }

        $albumData = json_decode($matches[1], true);
        if (!is_array($albumData) || !isset($albumData['images']) || !is_array($albumData['images'])) {
            return ['status' => 'not_found'];
        }

        $items = [];
        $viewportWidth = 0;
        $viewportHeight = 0;
        foreach ($albumData['images'] as $image) {
            $hash = isset($image['hash']) ? (string)$image['hash'] : '';
            $extension = isset($image['ext']) ? strtolower(ltrim((string)$image['ext'], '.')) : '';
            if ($hash === '' || preg_match('/^[A-Za-z0-9_]+$/', $hash) !== 1) continue;

            $mediaType = $this->resolveMediaType($extension);
            if (($image['animated'] ?? false) && ($image['prefer_video'] ?? false)) {
                $extension = 'mp4';
                $mediaType = 'video';
            } elseif ($mediaType === 'gifv') {
                $extension = 'mp4';
                $mediaType = 'video';
            }
            if ($mediaType !== 'image' && $mediaType !== 'video') continue;

            $items[] = [
                'url' => "https://i.imgur.com/" . rawurlencode($hash) . '.' . $extension,
                'mediaType' => $mediaType,
            ];
            if ($viewportWidth === 0 && $viewportHeight === 0) {
                $viewportWidth = max(0, (int)($image['width'] ?? 0));
                $viewportHeight = max(0, (int)($image['height'] ?? 0));
            }
        }

        return $items === [] ? ['status' => 'not_found'] : [
            'status' => 'ok',
            'items' => $items,
            'width' => $viewportWidth,
            'height' => $viewportHeight,
        ];
    }

    private function probeMedia(string $encodedId, string $ext): ?bool
    {
        $url = "https://i.imgur.com/$encodedId.$ext";
        $context = stream_context_create(['http' => ['method' => 'HEAD', 'ignore_errors' => true, 'timeout' => 5, 'header' => "User-Agent: PukiWiki-Imgur-Plugin/1.1\r\n"]]);
        $headers = @get_headers($url, false, $context);
        if (!$headers) return null;
        foreach ($headers as $h) {
            if (preg_match('/HTTP\/\d\.\d\s+(\d{3})/', $h, $m)) {
                $code = (int)$m[1];
                if ($code >= 200 && $code < 400) return true;
                if ($code >= 400 && $code < 500) return false;
            }
        }
        return null;
    }
}
