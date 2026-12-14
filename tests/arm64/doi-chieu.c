// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Đối chiếu bộ giả lập ARM64: chương trình này dịch cho ARM64 (chạy trong tools/gia-lap-arm64.js)
// và cho x86-64 (chạy thật) phải in ra giống hệt nhau. Chỉ dùng phép số nguyên đã định nghĩa rõ trong C.
typedef unsigned long u64; typedef long i64; typedef unsigned int u32; typedef int i32;
static long sys3(long n, long a, long b, long c){
#if defined(__aarch64__)
  register long x8 __asm__("x8")=n, x0 __asm__("x0")=a, x1 __asm__("x1")=b, x2 __asm__("x2")=c;
  __asm__ volatile("svc #0":"+r"(x0):"r"(x8),"r"(x1),"r"(x2):"memory"); return x0;
#else
  long r; long nn = n==64?1: n==63?0: 60;
  __asm__ volatile("syscall":"=a"(r):"a"(nn),"D"(a),"S"(b),"d"(c):"rcx","r11","memory"); return r;
#endif
}
static char buf[1<<16]; static int bp;
static void hex(u64 v){ for(int i=60;i>=0;i-=4) buf[bp++]="0123456789abcdef"[(v>>i)&15]; buf[bp++]='\n'; if(bp>60000){sys3(64,1,(long)buf,bp);bp=0;} }
static volatile u64 V[] = {0,1,2,3,7,31,32,33,63,64,65,0x7f,0x80,0xff,0x7fff,0x8000,0xffff,0x7fffffff,0x80000000,0xffffffff,0x100000000,
 0x123456789abcdef0,0x7fffffffffffffff,0x8000000000000000,0xffffffffffffffff,0xfffffffffffffffe,0xdeadbeefcafebabe,(u64)-5,(u64)-1000000007};
#define N (sizeof V/sizeof V[0])
__attribute__((noinline)) static void ops(u64 a, u64 b){
  u32 a32=a, b32=b; i32 s32=a, t32=b; i64 sa=a, sb=b;
  hex(a+b); hex(a-b); hex(a*b); hex(a&b); hex(a|b); hex(a^b); hex(~a);
  hex((u32)(a32+b32)); hex((u32)(a32-b32)); hex((u32)(a32*b32));
  hex(a<<(b&63)); hex(a>>(b&63)); hex((u64)(sa>>(b&63)));
  hex((u32)(a32<<(b&31))); hex(a32>>(b&31)); hex((u32)(s32>>(b&31)));
  hex(b? a/b : 0); hex(b? a%b : 0); hex(b && !(sa==(i64)0x8000000000000000&&sb==-1)? (u64)(sa/sb):0);
  hex(b && !(sa==(i64)0x8000000000000000&&sb==-1)? (u64)(sa%sb):0);
  hex(b32? a32/b32:0); hex(b32? a32%b32:0); hex(t32 && !(s32==(i32)0x80000000&&t32==-1)? (u32)(s32/t32):0);
  hex(t32 && !(s32==(i32)0x80000000&&t32==-1)? (u32)(s32%t32):0);
  hex(a? __builtin_clzl(a):64); hex(a? __builtin_ctzl(a):64); hex(__builtin_popcountl(a));
  hex(a32? __builtin_clz(a32):32); hex(a32? __builtin_ctz(a32):32); hex(__builtin_popcount(a32));
  hex(a<b); hex(sa<sb); hex(a==b); hex(a32<b32); hex(s32<t32); hex(s32>=t32); hex(a>=b);
  hex((u64)(i64)(signed char)a); hex((u64)(i64)(short)a); hex((u64)(i64)(i32)a); hex((u64)(u32)a);
  hex((a<<(b&63))|(a>>((64-(b&63))&63))); hex((u32)((a32<<(b&31))|(a32>>((32-(b&31))&31))));
  hex(sa<sb? a : b); hex(__builtin_bswap64(a)); hex(__builtin_bswap32(a32));
  unsigned __int128 p=(unsigned __int128)a*b; hex((u64)(p>>64)); __int128 q=(__int128)sa*sb; hex((u64)(q>>64));
}
void _start(void){
  for(unsigned i=0;i<N;i++) for(unsigned j=0;j<N;j++) ops(V[i],V[j]);
  sys3(64,1,(long)buf,bp);
#if defined(__aarch64__)
  sys3(93,0,0,0);
#else
  __asm__ volatile("mov $60,%eax; xor %edi,%edi; syscall");
#endif
  for(;;);
}
