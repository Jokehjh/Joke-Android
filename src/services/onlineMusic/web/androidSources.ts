import md5 from 'blueimp-md5';
import kugouPackage from 'virtual:folia-source/kugou';
import neteasePackage from 'virtual:folia-source/netease';
import qqPackage from 'virtual:folia-source/qq';
import { COVER_HOSTS as KUGOU_COVER_HOSTS, createSource as createKugouSource } from '../../../../sources/kugou/core';
import { createSource as createNeteaseSource } from '../../../../sources/netease/core';
import { PROXIED_COVER_HOSTS, createSource as createQqSource } from '../../../../sources/qq/core';
import { androidBridgeBase, installAndroidBridgeFetch } from './androidBridgeFetch';
import { registerFoliumWebSource, unregisterFoliumWebSource } from './foliumWebSource';
import builtinModPackages from 'virtual:folia-builtin-mods';
import { readBuiltinModEnabled } from '../../../mods/android/androidModPrefs';

// src/services/onlineMusic/web/androidSources.ts
// 安卓的音源注册：只带网易云、酷狗、QQ 三家（都走 apiBase → androidBridgeFetch → 原生内置桥）。
// 其余平台（Apple Music、Spotify、YouTube Music、汽水、波点、飞牛、洛雪）已从本构建移除：
// 既不注册音源，也不出现在登录面板、音源列表和首次启动的平台选择里。

// 封面的地址原样用：安卓的原生 fetch shim 已经把封面 CDN 放进白名单（不经跨域），不需要网页版的歌词代理。
const passthroughRelay = (url: string): string => url;

/** 网易云：KuGouMusicApi 式的 apiBase 换成本地桥。 */
const registerNetease = (): string[] => registerFoliumWebSource({
    package: neteasePackage,
    create: env => createNeteaseSource({ ...env, web: { apiBase: androidBridgeBase('netease') } }),
});

/** 酷狗：同一条桥，另外它要 md5（登录参数）与封面地址改写。 */
const registerKugou = (): string[] => registerFoliumWebSource({
    package: kugouPackage,
    create: env => createKugouSource({
        ...env,
        web: { apiBase: androidBridgeBase('kugou'), md5: (text: string) => md5(text), relayUrl: passthroughRelay },
    }),
    proxiedCoverHosts: KUGOU_COVER_HOSTS,
});

/** QQ 音乐：桥按 musicu 的路径接。 */
const registerQq = (): string[] => registerFoliumWebSource({
    package: qqPackage,
    create: env => createQqSource({
        ...env,
        web: { apiBase: androidBridgeBase('qq'), relayUrl: passthroughRelay },
    }),
    proxiedCoverHosts: PROXIED_COVER_HOSTS,
});

/**
 * 安卓带的平台：[sources/ 下的目录名, 注册函数]。顺序就是注册表（providerRegistry）的顺序。
 * 目录名同时是 `virtual:folia-builtin-mods` 里那个 `id`，模组开关按它找注册函数。
 */
const ANDROID_SOURCE_REGISTRARS: ReadonlyArray<readonly [string, () => string[]]> = [
    ['netease', registerNetease],
    ['kugou', registerKugou],
    ['qq', registerQq],
];

/** 目录名（音源短 id）→ 模组 id。 */
const modIdOfSource = new Map<string, string>(
    builtinModPackages.map(entry => [entry.id, entry.manifest.id] as const),
);

/**
 * 把安卓带的平台注册进宿主；一个平台注册失败不拖累别的。
 * 在模组窗口里关掉的内置音源模组这一轮不注册（下一次启动也不会）。
 */
export const registerAndroidSources = (): string[] => {
    installAndroidBridgeFetch();
    const ids: string[] = [];
    for (const [id, register] of ANDROID_SOURCE_REGISTRARS) {
        const modId = modIdOfSource.get(id) ?? id;
        if (!readBuiltinModEnabled(modId)) continue;
        try {
            ids.push(...register());
        } catch (error) {
            console.warn(`[Sources] Android: ${id} could not be registered`, error);
        }
    }
    return ids;
};

/**
 * 模组窗口里拨动了某个内置音源模组的开关：把它的音源从宿主上注销（关）或重新注册（开），当场生效。
 * 不认识这个模组 id 的返回 false（那是用户自己装的包，走原生那条路）。
 */
export const applyAndroidBuiltinSourceEnabled = (modId: string, enabled: boolean): boolean => {
    const entry = ANDROID_SOURCE_REGISTRARS.find(([id]) => (modIdOfSource.get(id) ?? id) === modId);
    if (entry === undefined) return false;
    const [sourceId, register] = entry;
    if (!enabled) {
        unregisterFoliumWebSource(modId);
        return true;
    }
    try {
        register();
    } catch (error) {
        console.warn(`[Sources] Android: ${sourceId} could not be registered again`, error);
        return false;
    }
    return true;
};
