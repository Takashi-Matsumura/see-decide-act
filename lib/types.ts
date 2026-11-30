/** 座標はすべて画像に対する 0-1000 の正規化値 [x1, y1, x2, y2] */
export type Box = [number, number, number, number];
export type Item = { label: string; box: Box };
export type Sensor = {
  id: string;
  text: string;
  /** 見つけたときに自動で立てる行動。空なら知らせるだけ */
  action: string;
  last: boolean | null;
  armed: boolean;
  misses: number;
};
export type TaskKind = "find" | "plan";
export type Task = {
  id: string;
  kind: TaskKind;
  text: string;
  /** 自動で立てた行動の場合、きっかけのセンサー */
  sensorId?: string;
  cause?: string;
};
export type Step = { action: "move" | "grasp" | "release"; target: number };
export type SensorReading = { id: string; text: string; match: boolean; reason: string };

export type Result = {
  id: string;
  kind: "sensor" | TaskKind;
  text: string;
  /** 自動で動いた場合のきっかけ */
  cause: string;
  answer: string;
  reason: string;
  items: Item[];
  steps: Step[];
  readings: SensorReading[];
  /** 音声で読み上げる文。空なら読み上げない */
  say: string;
  ms: number;
  at: number;
  frame: string;
};

/** 声の指示のうち、ロボットが動くもの。承諾されるまで実行しない */
export type Pending = {
  id: string;
  /** 時間切れの時刻（Mac の時計） */
  expires: number;
  heard: string;
  ask: string;
  op: "plan" | "addSensor";
  text: string;
  action: string;
};

export type HubState = { sensors: Sensor[]; task: Task | null; queue: Task[]; busy: boolean; pending: Pending | null };

export type HubEvent =
  | { type: "state"; state: HubState; /** 端末の時計とのずれを直すための、Mac の現在時刻 */ now: number }
  | { type: "result"; result: Result }
  | { type: "preview"; frame: string }
  /** 画面で再生中のロボットも止める */
  | { type: "stop" }
  | { type: "failure"; message: string };
