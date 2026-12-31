/** Later than any time, and small enough that sums of times stay machine integers. */
export const NEVER = 0x3fffffff;

/** Arrays over shared memory, so that workers read them without a copy. */
export const int32 = (length: number) => new Int32Array(new SharedArrayBuffer(length * 4));
export const uint32 = (length: number) => new Uint32Array(new SharedArrayBuffer(length * 4));
export const uint16 = (length: number) => new Uint16Array(new SharedArrayBuffer(length * 2));
export const uint8 = (length: number) => new Uint8Array(new SharedArrayBuffer(length));

export function int32From(values: ArrayLike<number>): Int32Array<SharedArrayBuffer> {
  const array = int32(values.length);
  array.set(values);

  return array;
}

export class IntList {
  public data = new Int32Array(1024);
  public length = 0;

  public push(value: number): void {
    if (this.length === this.data.length) {
      const data = new Int32Array(this.length * 2);
      data.set(this.data);
      this.data = data;
    }

    this.data[this.length++] = value;
  }

  public toArray(): Int32Array<ArrayBuffer> {
    return this.data.slice(0, this.length);
  }
}
