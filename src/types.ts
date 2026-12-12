export interface RtspStreamInfo {
    name: string;
    rtspUrl: string;
    width?: number;
    height?: number;
    videoCodec?: string;
    audioCodec?: string;
    audioSampleRate?: number;
    audioChannels?: number;
}

export interface DeviceCapabilities {
    hasPtz: boolean;
    ptzCapabilities?: {
        pan?: boolean;
        tilt?: boolean;
        zoom?: boolean;
    };
    hasIntercom: boolean;
    /** True when the selected streams expose an audio track (advertise audio to the NVR). */
    hasAudio: boolean;
    hasMotionSensor: boolean;
    hasAudioSensor: boolean;
    hasObjectDetection: boolean;
}

export interface OnvifEvent {
    topic: string;
    timestamp: Date;
    source: string;
    data: Record<string, string | boolean | number>;
}

export interface OnvifServiceConfig {
    deviceName: string;
    deviceId: string;
    manufacturer: string;
    model: string;
    firmwareVersion: string;
    serialNumber: string;
    hostname: string;
    onvifIp?: string;
    /** When true, onvifIp is only used in SOAP responses, not for server binding */
    proxyMode?: boolean;
    onvifPort: number;
    streams: RtspStreamInfo[];
    username?: string;
    password?: string;
    capabilities: DeviceCapabilities;
    /** Callback to get a JPEG snapshot from the camera */
    getSnapshot?: () => Promise<Buffer>;
    /** Callback to forward a PTZ command to the camera (Scrypted PanTiltZoomCommand). */
    ptzCommand?: (command: { movement?: string; pan?: number; tilt?: number; speed?: number; preset?: string }) => void;
    /**
     * Current position in ONVIF generic space (-1..1). null = the device doesn't track its
     * position (GetStatus reports 0,0 as before); undefined = it does, but it's unknown now.
     */
    getPtzPosition?: () => Promise<{ pan: number; tilt: number; moving?: boolean } | null | undefined>;
    /** Current presets of the device (token → name), from ptzCapabilities.presets. */
    getPtzPresets?: () => Record<string, string>;
    /** Save the current position as a preset; resolves to the preset token. Absent if the device can't save presets. */
    ptzSetPreset?: (token: string, name: string) => Promise<string>;
    /** Delete a saved preset. Absent if the device can't remove presets. */
    ptzRemovePreset?: (token: string) => Promise<void>;
}
