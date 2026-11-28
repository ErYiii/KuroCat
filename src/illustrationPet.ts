import cartoonUrl from './assets/meiduan/cartoon.png';

/**
 * 「插画模式」宠物：把美短卡通素材当作精灵图画到 2D 画布上。
 *
 * 素材是一张位图，没有分层骨骼，所以只做整体形变：
 * 呼吸起伏、打字前倾、按键弹跳、睡觉下沉。不做眨眼/够鼠标这类需要分件的动作。
 */

const SRC_W = 1024;
const SRC_H = 1536;
/** 去掉透明留白后的内容包围盒（由 assets/meiduan 里的原图量出来的） */
const BBOX = { x: 107, y: 95, w: 869, h: 1396 };

/** 落位：内容宽 186，底边压在键盘上沿附近，水平中心略偏左（和程序化猫一致） */
const TARGET_W = 186;
const CONTENT_BOTTOM = 322;
const CONTENT_CX = 202;

export interface IllustrationPose {
  /** -1..1 呼吸相位 */
  breath: number;
  /** 0..1 睡眠程度 */
  sleep: number;
  /** 0..1 打字前倾 */
  typing: number;
  /** 0..1 刚按键的弹跳余量 */
  press: number;
  /** 弧度，头部倾斜 */
  tilt: number;
}

export class IllustrationPet {
  private img: HTMLImageElement | null = null;
  private ready = false;
  private failed = false;

  constructor() {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.ready = true;
    };
    img.onerror = () => {
      this.failed = true;
      console.warn('[illustration] 美短素材加载失败，回退到程序化渲染');
    };
    img.src = cartoonUrl;
    this.img = img;
  }

  public get isReady(): boolean {
    return this.ready;
  }

  public get isFailed(): boolean {
    return this.failed;
  }

  public draw(ctx: CanvasRenderingContext2D, pose: IllustrationPose): boolean {
    if (!this.ready || !this.img) return false;

    const s = TARGET_W / BBOX.w;
    const drawW = SRC_W * s;
    const drawH = SRC_H * s;
    const imgX = CONTENT_CX - TARGET_W * 0.5 - BBOX.x * s;
    const imgY = CONTENT_BOTTOM - (BBOX.y + BBOX.h) * s;

    // 呼吸：竖向轻微起伏，锚在屁股（底边）
    const breathe = pose.breath * 0.009;
    const sleepDroop = pose.sleep * 0.012;
    const scaleY = 1 + breathe - sleepDroop;

    // 位移：呼吸浮动 + 打字前倾下沉 + 按键弹跳
    const dy = pose.breath * 0.7 + pose.typing * 1.1 - pose.press * 2.4;

    // 接触阴影
    ctx.save();
    ctx.globalAlpha = 0.16 * (1 - pose.sleep * 0.35);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(CONTENT_CX, CONTENT_BOTTOM + 6, TARGET_W * 0.44, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(CONTENT_CX, CONTENT_BOTTOM + dy);
    ctx.rotate(pose.tilt * 0.32);
    ctx.scale(1, scaleY);
    ctx.drawImage(this.img, imgX - CONTENT_CX, imgY - CONTENT_BOTTOM, drawW, drawH);
    ctx.restore();
    return true;
  }
}
