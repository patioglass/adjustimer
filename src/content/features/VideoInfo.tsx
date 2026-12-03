import { useAtom } from "jotai";
import { ReactElement, useEffect, useRef, useState } from "react";
import { getVideo, updateLocationSignalAtom } from "../atom";
import {
    ADJUSTIMER_WINDOW_TYPE_CLOSE,
    ADJUSTIMER_WINDOW_TYPE_READY,
    ADJUSTIMER_WINDOW_UPDATE,
    ADJUSTIMER_WINDOW_UPDATE_AD,
    CONTENT_SCRIPT_TYPE_UPDATE,
    REGEX_URL_AMAZON_PRIME,
    REGEX_URL_DANIME,
    REGEX_URL_DISNEY_PLUS,
    REGEX_URL_NETFLIX,
    REGEX_URL_NICONICO,
    REGEX_URL_PRIME_VIDDEO,
    REGEX_URL_TVER,
    REGEX_URL_UNEXT,
    REGEX_URL_YOUTUBE,
    VideoState,
} from "../../constants";
import { useMutationObserver } from "../hooks";

let isAdjusTimer = false;

const findDisneyPlusTimeline = (root: Element | ShadowRoot): Element | null => {
    const timeline = root.querySelector('[data-qa="progress-bar.seekableRange"][aria-valuenow]');
    if (timeline) return timeline;

    for (const element of root.querySelectorAll("*")) {
        if (element.shadowRoot) {
            const timeline = findDisneyPlusTimeline(element.shadowRoot);
            if (timeline) return timeline;
        }
    }
    return null;
};

const VideoInfo = (): ReactElement => {
    const [ video, setVideo ] = useAtom(getVideo); // AdjusTimer側に送るvideo情報
    const [ updateLocationSignal ] = useAtom(updateLocationSignalAtom);
    const [ videoElement, setVideoElement ] = useState<HTMLVideoElement>(); // 現在ウォッチしているvideo要素

    const [ updateFlag, setUpdateFlag ] = useState<boolean>(false); // 何かしらの更新をAdjusTimerから受け取った場合にスイッチ
    const urlRef = useRef(location);
    const [ currentLocation, setCurrentLocation ] = useState<Location>(urlRef.current); // 現在のページ

    /**
     * 指定したファイルの中身をscriptタグに追記する（jsの挿入に使う）
     * @param {string} file 挿入したいファイルのURL
     * @param {string} node appendChildで挿入するタグ名
     */
    const injectScript = (file: string, node: string) => {
        const fileName = file.split("/").pop();
        const extensionScript = document.querySelector(`script[src*='${fileName}']`);
        if (!extensionScript) {
            const th = document.getElementsByTagName(node)[0];
            const s = document.createElement('script');
            s.setAttribute('type', 'text/javascript');
            s.setAttribute('src', file);
            th.appendChild(s);
        }
    }

    /**
     * 現ページのvideo要素を取得する
     * @param {Location} location 現在のlocation情報
     * @param {HTMLVideoElement | null | undefined} targetVideo 取得できたvideo要素
     */
    const getVideoElement = (location: Location): HTMLVideoElement | null | undefined => {
        let targetVideo: HTMLVideoElement | null | undefined;
        switch(true) {
            case REGEX_URL_DANIME.test(location.href):
            case REGEX_URL_YOUTUBE.test(location.href):
            case REGEX_URL_NICONICO.test(location.href):
            case REGEX_URL_TVER.test(location.href):
            case REGEX_URL_NETFLIX.test(location.href):
            case REGEX_URL_UNEXT.test(location.href):
            case REGEX_URL_AMAZON_PRIME.test(location.href):
            case REGEX_URL_PRIME_VIDDEO.test(location.href):
                targetVideo = document.querySelector("video");
                break;
            default:
                break;
        }
        return targetVideo;
    }

    /**
     *
     * ・ページ移動が起きる(Locationの変更) 
     * ・updateFlagの更新(service workerからの更新通知) 
     * ⇒ video の 更新を行う
     *
     */
    const updateVideoElement = (): void => {
        if (REGEX_URL_DISNEY_PLUS.test(currentLocation.href)) {
            updateVideo();
            return;
        }
        // 現在のページのvideo要素を取得しなおす
        const currentVideoElement = getVideoElement(currentLocation);
        if (currentVideoElement) {
            console.log("Content script: Reflesh video.")
            // videoElement の更新
            setVideoElement(currentVideoElement);
            updateVideo();
        }
    }
    const updateLocation = (): void => {
        setCurrentLocation(location);
        updateVideoElement();
    }
    // headタグの変化でページ移動を検出
    useMutationObserver(document.head, updateLocation);

    const isDisneyPlus = location.hostname === "www.disneyplus.com" || location.hostname === "disneyplus.com";
    useEffect(() => {
        if (!isDisneyPlus) return;

        injectScript(chrome.runtime.getURL("adjustimer-disney-plus-loader.js"), "body");
        const interval = window.setInterval(() => {
            if (REGEX_URL_DISNEY_PLUS.test(location.href)) updateVideo();
        }, 500);
        return () => window.clearInterval(interval);
    }, [isDisneyPlus]);

    // netflix対応（atom側でタイトルの変更があった際にupdateLocationSignalの変更を検知する）
    useEffect(() => {
        updateLocation();
        updateVideoElement();
        if (REGEX_URL_NETFLIX.test(location.href)) {
            injectScript(chrome.runtime.getURL("adjustimer-netflix-loader.js"), "body");
        } else if (REGEX_URL_AMAZON_PRIME.test(location.href) || REGEX_URL_PRIME_VIDDEO.test(location.href)) {
            injectScript(chrome.runtime.getURL("adjustimer-amazon-loader.js"), "body");
        }
    }, [updateLocationSignal]);

    useEffect(() => {
        updateVideoElement();
    }, [updateFlag]);

    /**
     *
     * video の 更新があった際に
     * content script ⇒ service workerに動画情報を送信する
     *
     */
    const updateVideo = (): void => {
        if (!isAdjusTimer) return;

        let currentTime = videoElement?.currentTime;
        if (REGEX_URL_DISNEY_PLUS.test(currentLocation.href)) {
            const positionMs = document.querySelector("disney-web-player")
                ?.getAttribute("data-adjustimer-disney-position-ms");
            if (positionMs?.trim()) {
                currentTime = Number(positionMs) / 1000;
            } else {
                const playerUi = document.querySelector("disney-web-player-ui");
                const timeline = playerUi && (findDisneyPlusTimeline(playerUi)
                    ?? (playerUi.shadowRoot && findDisneyPlusTimeline(playerUi.shadowRoot)));
                const value = timeline?.getAttribute("aria-valuenow");
                if (!value?.trim()) return;
                currentTime = Number(value);
            }

            if (!Number.isFinite(currentTime) || currentTime < 0) return;
        }

        setVideo({
            currentLocation: currentLocation,
            currentTime
        });
        const updateVideoState: VideoState = {
            title: video.title,
            subTitle: video.subTitle,
            url: video.url,
            currentTime: video.currentTime,
            pageType: video.pageType,
            isAdBreak: video.isAdBreak,
            adBreakRemainTime: video.adBreakRemainTime,
        }
        chrome.runtime.sendMessage(
            Object.assign({action: CONTENT_SCRIPT_TYPE_UPDATE}, updateVideoState)
        );
    }
    /**
     *
     * 動画の対象 videoElement が変わった際に、時間の更新イベントを登録しなおす
     * addEventListener('timeupdate')
     * Amazon Primeでは、挿入した再生状態要素の属性変更を監視する
     * 広告動画の判定でprogressを使う（ニコニコ対応）
     *
     */
      useEffect(() => {
        console.log("Content script: update video Element.");
        if (!videoElement) return;

        const isAmazonPrime = REGEX_URL_AMAZON_PRIME.test(currentLocation.href)
            || REGEX_URL_PRIME_VIDDEO.test(currentLocation.href);

        if (isAmazonPrime) {
            const playbackStateObserver = new MutationObserver(updateVideo);
            const observePlaybackState = (): boolean => {
                const amazonPlaybackState = document.getElementById("adjustimer-amazon-playback-state");
                if (!amazonPlaybackState) return false;

                playbackStateObserver.observe(amazonPlaybackState, { attributes: true });
                return true;
            };

            const playbackStateElementObserver = new MutationObserver(() => {
                if (observePlaybackState()) {
                    playbackStateElementObserver.disconnect();
                }
            });

            if (!observePlaybackState()) {
                playbackStateElementObserver.observe(document.documentElement, { childList: true, subtree: true });
            }

            return () => {
                playbackStateObserver.disconnect();
                playbackStateElementObserver.disconnect();
            };
        }

        console.log("Content script: start timeupdate.")
        const videoElements = document.querySelectorAll("video");
        videoElements.forEach((v) => v.addEventListener('progress', updateVideo));
        videoElement.addEventListener('timeupdate', updateVideo);

        return () => {
            videoElements.forEach((v) => v.removeEventListener('progress', updateVideo));
            videoElement.removeEventListener('timeupdate', updateVideo);
        };
    }, [videoElement, currentLocation]);

    /**
     * content script ⇐ service workerから受信部を最初に定義
     * AdjusTimerが起動する
     * AdjusTimerから「情報を取得する」が押下される etc...
     */
    useEffect(() => {
        setVideo({
            currentLocation: currentLocation,
            currentTime: 0
        });
        chrome.runtime.onMessage.addListener(onMessageServiceWorker);
        return () => {
            chrome.runtime.onMessage.removeListener(onMessageServiceWorker);
        }
    }, []);

    useEffect(() => {
        // dアニメ、U-NEXTは「動画再生」がデフォルトなので、名前を変える
        if (video.title) {
            if (REGEX_URL_DANIME.test(currentLocation.href) || REGEX_URL_UNEXT.test(currentLocation.href)) {
                document.title = `${video.title} - ${video.subTitle} | ${video.pageType}`;
            }
        }
    }, [video])

    const onMessageServiceWorker = (message: any) => {
        // service workerからのaction別に処理する
        switch(message.action) {
            case ADJUSTIMER_WINDOW_TYPE_READY:
                isAdjusTimer = true;
                break;
            case ADJUSTIMER_WINDOW_UPDATE:
            case ADJUSTIMER_WINDOW_UPDATE_AD:
                isAdjusTimer = true;
                // Amazon Prime専用、injectしたjsをクリアさせるために、属性を付与する
                if (document.getElementById("adjustimer-amazon-playback-state")) {
                    const amazonPlaybackState = document.getElementById("adjustimer-amazon-playback-state");
                    amazonPlaybackState?.setAttribute("data-reflesh", "true");
                }
                // videoElementを更新させ、updateVideoを発火させる
                setUpdateFlag((updateFlag) => !updateFlag);
                break;
            case ADJUSTIMER_WINDOW_TYPE_CLOSE:
                isAdjusTimer = false;
                break;
            default:
                break;
        }
        // 広告時間の更新はログが出過ぎるので、ログ出力しない
        if (message.action === ADJUSTIMER_WINDOW_UPDATE_AD) return;
        console.log(`Content Script: receive service worker.Type: ${message.action}`);
    }
    return (
        <>
        </>
    )
}

export default VideoInfo;
