# Bảng ký hiệu gọn / Compact symbol table

437 lệnh / instructions, 20 khai báo / declarations.

## Khai báo / Declarations

```
f                     @0:1      func
l                     @0:2      local
imp                   @0:3      import
t                     @0:4      table
m                     @0:5      memory
g                     @0:6      global
exp                   @0:7      export
start                 @0:8      start
e                     @0:9      elem
e.p                   @0:9:1    elem.passive
e.t                   @0:9:2    elem.table
e.d                   @0:9:3    elem.declare
e.x                   @0:9:4    elem.expr
e.px                  @0:9:5    elem.passive_expr
e.tx                  @0:9:6    elem.table_expr
e.dx                  @0:9:7    elem.declare_expr
d                     @0:11     data
d.p                   @0:11:1   data.passive
d.m                   @0:11:2   data.memory
d.n                   @0:12     datacount
```

## Lệnh chung / General

```
trap                  @0        unreachable
nop                   @1        nop
blk                   @2        block
loop                  @3        loop
if                    @4        if
else                  @5        else
end                   @11       end
br                    @12       br
brif                  @13       br_if
brt                   @14       br_table
ret                   @15       return
call                  @16       call
calli                 @17       call_indirect
drop                  @26       drop
sel                   @27       select
l.g                   @32       local.get
l.s                   @33       local.set
l.t                   @34       local.tee
g.g                   @35       global.get
g.s                   @36       global.set
m.size                @63       memory.size
m.grow                @64       memory.grow
r.null                @208      ref.null
r.isnull              @209      ref.is_null
r.f                   @210      ref.func
sel.t                 @28       select_t
t.g                   @37       table.get
t.s                   @38       table.set
m.init                @252:8    memory.init
d.drop                @252:9    data.drop
m.copy                @252:10   memory.copy
m.fill                @252:11   memory.fill
t.init                @252:12   table.init
e.drop                @252:13   elem.drop
t.copy                @252:14   table.copy
t.grow                @252:15   table.grow
t.size                @252:16   table.size
t.fill                @252:17   table.fill
```

## n32

```
n32.ld                @40       i32.load
n32.ld8s              @44       i32.load8_s
n32.ld8u              @45       i32.load8_u
n32.ld16s             @46       i32.load16_s
n32.ld16u             @47       i32.load16_u
n32.st                @54       i32.store
n32.st8               @58       i32.store8
n32.st16              @59       i32.store16
n32.c                 @65       i32.const
n32.==0               @69       i32.eqz
n32.==                @70       i32.eq
n32.!=                @71       i32.ne
n32.<s                @72       i32.lt_s
n32.<u                @73       i32.lt_u
n32.>s                @74       i32.gt_s
n32.>u                @75       i32.gt_u
n32.<=s               @76       i32.le_s
n32.<=u               @77       i32.le_u
n32.>=s               @78       i32.ge_s
n32.>=u               @79       i32.ge_u
n32.clz               @103      i32.clz
n32.ctz               @104      i32.ctz
n32.cnt               @105      i32.popcnt
n32.+                 @106      i32.add
n32.-                 @107      i32.sub
n32.*                 @108      i32.mul
n32./s                @109      i32.div_s
n32./u                @110      i32.div_u
n32.%s                @111      i32.rem_s
n32.%u                @112      i32.rem_u
n32.&                 @113      i32.and
n32.|                 @114      i32.or
n32.^                 @115      i32.xor
n32.<<                @116      i32.shl
n32.>>s               @117      i32.shr_s
n32.>>u               @118      i32.shr_u
n32.rol               @119      i32.rotl
n32.ror               @120      i32.rotr
n32.wrap.n64          @167      i32.wrap_i64
n32.trunc.f32s        @168      i32.trunc_f32_s
n32.trunc.f32u        @169      i32.trunc_f32_u
n32.trunc.f64s        @170      i32.trunc_f64_s
n32.trunc.f64u        @171      i32.trunc_f64_u
n32.bits.f32          @188      i32.reinterpret_f32
n32.ext8s             @192      i32.extend8_s
n32.ext16s            @193      i32.extend16_s
n32.sat.f32s          @252:0    i32.trunc_sat_f32_s
n32.sat.f32u          @252:1    i32.trunc_sat_f32_u
n32.sat.f64s          @252:2    i32.trunc_sat_f64_s
n32.sat.f64u          @252:3    i32.trunc_sat_f64_u
```

## n64

```
n64.ld                @41       i64.load
n64.ld8s              @48       i64.load8_s
n64.ld8u              @49       i64.load8_u
n64.ld16s             @50       i64.load16_s
n64.ld16u             @51       i64.load16_u
n64.ld32s             @52       i64.load32_s
n64.ld32u             @53       i64.load32_u
n64.st                @55       i64.store
n64.st8               @60       i64.store8
n64.st16              @61       i64.store16
n64.st32              @62       i64.store32
n64.c                 @66       i64.const
n64.==0               @80       i64.eqz
n64.==                @81       i64.eq
n64.!=                @82       i64.ne
n64.<s                @83       i64.lt_s
n64.<u                @84       i64.lt_u
n64.>s                @85       i64.gt_s
n64.>u                @86       i64.gt_u
n64.<=s               @87       i64.le_s
n64.<=u               @88       i64.le_u
n64.>=s               @89       i64.ge_s
n64.>=u               @90       i64.ge_u
n64.clz               @121      i64.clz
n64.ctz               @122      i64.ctz
n64.cnt               @123      i64.popcnt
n64.+                 @124      i64.add
n64.-                 @125      i64.sub
n64.*                 @126      i64.mul
n64./s                @127      i64.div_s
n64./u                @128      i64.div_u
n64.%s                @129      i64.rem_s
n64.%u                @130      i64.rem_u
n64.&                 @131      i64.and
n64.|                 @132      i64.or
n64.^                 @133      i64.xor
n64.<<                @134      i64.shl
n64.>>s               @135      i64.shr_s
n64.>>u               @136      i64.shr_u
n64.rol               @137      i64.rotl
n64.ror               @138      i64.rotr
n64.ext.n32s          @172      i64.extend_i32_s
n64.ext.n32u          @173      i64.extend_i32_u
n64.trunc.f32s        @174      i64.trunc_f32_s
n64.trunc.f32u        @175      i64.trunc_f32_u
n64.trunc.f64s        @176      i64.trunc_f64_s
n64.trunc.f64u        @177      i64.trunc_f64_u
n64.bits.f64          @189      i64.reinterpret_f64
n64.ext8s             @194      i64.extend8_s
n64.ext16s            @195      i64.extend16_s
n64.ext32s            @196      i64.extend32_s
n64.sat.f32s          @252:4    i64.trunc_sat_f32_s
n64.sat.f32u          @252:5    i64.trunc_sat_f32_u
n64.sat.f64s          @252:6    i64.trunc_sat_f64_s
n64.sat.f64u          @252:7    i64.trunc_sat_f64_u
```

## f32

```
f32.ld                @42       f32.load
f32.st                @56       f32.store
f32.c                 @67       f32.const
f32.==                @91       f32.eq
f32.!=                @92       f32.ne
f32.<                 @93       f32.lt
f32.>                 @94       f32.gt
f32.<=                @95       f32.le
f32.>=                @96       f32.ge
f32.abs               @139      f32.abs
f32.neg               @140      f32.neg
f32.ceil              @141      f32.ceil
f32.floor             @142      f32.floor
f32.trunc             @143      f32.trunc
f32.near              @144      f32.nearest
f32.sqrt              @145      f32.sqrt
f32.+                 @146      f32.add
f32.-                 @147      f32.sub
f32.*                 @148      f32.mul
f32./                 @149      f32.div
f32.min               @150      f32.min
f32.max               @151      f32.max
f32.cpsgn             @152      f32.copysign
f32.cvt.n32s          @178      f32.convert_i32_s
f32.cvt.n32u          @179      f32.convert_i32_u
f32.cvt.n64s          @180      f32.convert_i64_s
f32.cvt.n64u          @181      f32.convert_i64_u
f32.dem.f64           @182      f32.demote_f64
f32.bits.n32          @190      f32.reinterpret_i32
```

## f64

```
f64.ld                @43       f64.load
f64.st                @57       f64.store
f64.c                 @68       f64.const
f64.==                @97       f64.eq
f64.!=                @98       f64.ne
f64.<                 @99       f64.lt
f64.>                 @100      f64.gt
f64.<=                @101      f64.le
f64.>=                @102      f64.ge
f64.abs               @153      f64.abs
f64.neg               @154      f64.neg
f64.ceil              @155      f64.ceil
f64.floor             @156      f64.floor
f64.trunc             @157      f64.trunc
f64.near              @158      f64.nearest
f64.sqrt              @159      f64.sqrt
f64.+                 @160      f64.add
f64.-                 @161      f64.sub
f64.*                 @162      f64.mul
f64./                 @163      f64.div
f64.min               @164      f64.min
f64.max               @165      f64.max
f64.cpsgn             @166      f64.copysign
f64.cvt.n32s          @183      f64.convert_i32_s
f64.cvt.n32u          @184      f64.convert_i32_u
f64.cvt.n64s          @185      f64.convert_i64_s
f64.cvt.n64u          @186      f64.convert_i64_u
f64.pro.f32           @187      f64.promote_f32
f64.bits.n64          @191      f64.reinterpret_i64
```

## v

```
v.ld                  @253:0    v128.load
v.ld8x8s              @253:1    v128.load8x8_s
v.ld8x8u              @253:2    v128.load8x8_u
v.ld16x4s             @253:3    v128.load16x4_s
v.ld16x4u             @253:4    v128.load16x4_u
v.ld32x2s             @253:5    v128.load32x2_s
v.ld32x2u             @253:6    v128.load32x2_u
v.ld8spl              @253:7    v128.load8_splat
v.ld16spl             @253:8    v128.load16_splat
v.ld32spl             @253:9    v128.load32_splat
v.ld64spl             @253:10   v128.load64_splat
v.st                  @253:11   v128.store
v.c                   @253:12   v128.const
v.~                   @253:77   v128.not
v.&                   @253:78   v128.and
v.&~                  @253:79   v128.andnot
v.|                   @253:80   v128.or
v.^                   @253:81   v128.xor
v.sel                 @253:82   v128.bitselect
v.any                 @253:83   v128.any_true
v.ld8ln               @253:84   v128.load8_lane
v.ld16ln              @253:85   v128.load16_lane
v.ld32ln              @253:86   v128.load32_lane
v.ld64ln              @253:87   v128.load64_lane
v.st8ln               @253:88   v128.store8_lane
v.st16ln              @253:89   v128.store16_lane
v.st32ln              @253:90   v128.store32_lane
v.st64ln              @253:91   v128.store64_lane
v.ld32z               @253:92   v128.load32_zero
v.ld64z               @253:93   v128.load64_zero
```

## n8x16

```
n8x16.shuf            @253:13   i8x16.shuffle
n8x16.swiz            @253:14   i8x16.swizzle
n8x16.spl             @253:15   i8x16.splat
n8x16.g_s             @253:21   i8x16.extract_lane_s
n8x16.g_u             @253:22   i8x16.extract_lane_u
n8x16.s               @253:23   i8x16.replace_lane
n8x16.==              @253:35   i8x16.eq
n8x16.!=              @253:36   i8x16.ne
n8x16.<s              @253:37   i8x16.lt_s
n8x16.<u              @253:38   i8x16.lt_u
n8x16.>s              @253:39   i8x16.gt_s
n8x16.>u              @253:40   i8x16.gt_u
n8x16.<=s             @253:41   i8x16.le_s
n8x16.<=u             @253:42   i8x16.le_u
n8x16.>=s             @253:43   i8x16.ge_s
n8x16.>=u             @253:44   i8x16.ge_u
n8x16.abs             @253:96   i8x16.abs
n8x16.neg             @253:97   i8x16.neg
n8x16.cnt             @253:98   i8x16.popcnt
n8x16.all             @253:99   i8x16.all_true
n8x16.mask            @253:100  i8x16.bitmask
n8x16.nar.n16x8s      @253:101  i8x16.narrow_i16x8_s
n8x16.nar.n16x8u      @253:102  i8x16.narrow_i16x8_u
n8x16.<<              @253:107  i8x16.shl
n8x16.>>s             @253:108  i8x16.shr_s
n8x16.>>u             @253:109  i8x16.shr_u
n8x16.+               @253:110  i8x16.add
n8x16.+sat_s          @253:111  i8x16.add_sat_s
n8x16.+sat_u          @253:112  i8x16.add_sat_u
n8x16.-               @253:113  i8x16.sub
n8x16.-sat_s          @253:114  i8x16.sub_sat_s
n8x16.-sat_u          @253:115  i8x16.sub_sat_u
n8x16.min_s           @253:118  i8x16.min_s
n8x16.min_u           @253:119  i8x16.min_u
n8x16.max_s           @253:120  i8x16.max_s
n8x16.max_u           @253:121  i8x16.max_u
n8x16.avg_u           @253:123  i8x16.avgr_u
```

## n16x8

```
n16x8.spl             @253:16   i16x8.splat
n16x8.g_s             @253:24   i16x8.extract_lane_s
n16x8.g_u             @253:25   i16x8.extract_lane_u
n16x8.s               @253:26   i16x8.replace_lane
n16x8.==              @253:45   i16x8.eq
n16x8.!=              @253:46   i16x8.ne
n16x8.<s              @253:47   i16x8.lt_s
n16x8.<u              @253:48   i16x8.lt_u
n16x8.>s              @253:49   i16x8.gt_s
n16x8.>u              @253:50   i16x8.gt_u
n16x8.<=s             @253:51   i16x8.le_s
n16x8.<=u             @253:52   i16x8.le_u
n16x8.>=s             @253:53   i16x8.ge_s
n16x8.>=u             @253:54   i16x8.ge_u
n16x8.+pair.n8x16s    @253:124  i16x8.extadd_pairwise_i8x16_s
n16x8.+pair.n8x16u    @253:125  i16x8.extadd_pairwise_i8x16_u
n16x8.abs             @253:128  i16x8.abs
n16x8.neg             @253:129  i16x8.neg
n16x8.*q15sat_s       @253:130  i16x8.q15mulr_sat_s
n16x8.all             @253:131  i16x8.all_true
n16x8.mask            @253:132  i16x8.bitmask
n16x8.nar.n32x4s      @253:133  i16x8.narrow_i32x4_s
n16x8.nar.n32x4u      @253:134  i16x8.narrow_i32x4_u
n16x8.extlo.n8x16s    @253:135  i16x8.extend_low_i8x16_s
n16x8.exthi.n8x16s    @253:136  i16x8.extend_high_i8x16_s
n16x8.extlo.n8x16u    @253:137  i16x8.extend_low_i8x16_u
n16x8.exthi.n8x16u    @253:138  i16x8.extend_high_i8x16_u
n16x8.<<              @253:139  i16x8.shl
n16x8.>>s             @253:140  i16x8.shr_s
n16x8.>>u             @253:141  i16x8.shr_u
n16x8.+               @253:142  i16x8.add
n16x8.+sat_s          @253:143  i16x8.add_sat_s
n16x8.+sat_u          @253:144  i16x8.add_sat_u
n16x8.-               @253:145  i16x8.sub
n16x8.-sat_s          @253:146  i16x8.sub_sat_s
n16x8.-sat_u          @253:147  i16x8.sub_sat_u
n16x8.*               @253:149  i16x8.mul
n16x8.min_s           @253:150  i16x8.min_s
n16x8.min_u           @253:151  i16x8.min_u
n16x8.max_s           @253:152  i16x8.max_s
n16x8.max_u           @253:153  i16x8.max_u
n16x8.avg_u           @253:155  i16x8.avgr_u
n16x8.*lo.n8x16s      @253:156  i16x8.extmul_low_i8x16_s
n16x8.*hi.n8x16s      @253:157  i16x8.extmul_high_i8x16_s
n16x8.*lo.n8x16u      @253:158  i16x8.extmul_low_i8x16_u
n16x8.*hi.n8x16u      @253:159  i16x8.extmul_high_i8x16_u
```

## n32x4

```
n32x4.spl             @253:17   i32x4.splat
n32x4.g               @253:27   i32x4.extract_lane
n32x4.s               @253:28   i32x4.replace_lane
n32x4.==              @253:55   i32x4.eq
n32x4.!=              @253:56   i32x4.ne
n32x4.<s              @253:57   i32x4.lt_s
n32x4.<u              @253:58   i32x4.lt_u
n32x4.>s              @253:59   i32x4.gt_s
n32x4.>u              @253:60   i32x4.gt_u
n32x4.<=s             @253:61   i32x4.le_s
n32x4.<=u             @253:62   i32x4.le_u
n32x4.>=s             @253:63   i32x4.ge_s
n32x4.>=u             @253:64   i32x4.ge_u
n32x4.+pair.n16x8s    @253:126  i32x4.extadd_pairwise_i16x8_s
n32x4.+pair.n16x8u    @253:127  i32x4.extadd_pairwise_i16x8_u
n32x4.abs             @253:160  i32x4.abs
n32x4.neg             @253:161  i32x4.neg
n32x4.all             @253:163  i32x4.all_true
n32x4.mask            @253:164  i32x4.bitmask
n32x4.extlo.n16x8s    @253:167  i32x4.extend_low_i16x8_s
n32x4.exthi.n16x8s    @253:168  i32x4.extend_high_i16x8_s
n32x4.extlo.n16x8u    @253:169  i32x4.extend_low_i16x8_u
n32x4.exthi.n16x8u    @253:170  i32x4.extend_high_i16x8_u
n32x4.<<              @253:171  i32x4.shl
n32x4.>>s             @253:172  i32x4.shr_s
n32x4.>>u             @253:173  i32x4.shr_u
n32x4.+               @253:174  i32x4.add
n32x4.-               @253:177  i32x4.sub
n32x4.*               @253:181  i32x4.mul
n32x4.min_s           @253:182  i32x4.min_s
n32x4.min_u           @253:183  i32x4.min_u
n32x4.max_s           @253:184  i32x4.max_s
n32x4.max_u           @253:185  i32x4.max_u
n32x4.dot.n16x8s      @253:186  i32x4.dot_i16x8_s
n32x4.*lo.n16x8s      @253:188  i32x4.extmul_low_i16x8_s
n32x4.*hi.n16x8s      @253:189  i32x4.extmul_high_i16x8_s
n32x4.*lo.n16x8u      @253:190  i32x4.extmul_low_i16x8_u
n32x4.*hi.n16x8u      @253:191  i32x4.extmul_high_i16x8_u
n32x4.sat.f32x4s      @253:248  i32x4.trunc_sat_f32x4_s
n32x4.sat.f32x4u      @253:249  i32x4.trunc_sat_f32x4_u
n32x4.sat.f64x2z_s    @253:252  i32x4.trunc_sat_f64x2_s_zero
n32x4.sat.f64x2z_u    @253:253  i32x4.trunc_sat_f64x2_u_zero
```

## n64x2

```
n64x2.spl             @253:18   i64x2.splat
n64x2.g               @253:29   i64x2.extract_lane
n64x2.s               @253:30   i64x2.replace_lane
n64x2.abs             @253:192  i64x2.abs
n64x2.neg             @253:193  i64x2.neg
n64x2.all             @253:195  i64x2.all_true
n64x2.mask            @253:196  i64x2.bitmask
n64x2.extlo.n32x4s    @253:199  i64x2.extend_low_i32x4_s
n64x2.exthi.n32x4s    @253:200  i64x2.extend_high_i32x4_s
n64x2.extlo.n32x4u    @253:201  i64x2.extend_low_i32x4_u
n64x2.exthi.n32x4u    @253:202  i64x2.extend_high_i32x4_u
n64x2.<<              @253:203  i64x2.shl
n64x2.>>s             @253:204  i64x2.shr_s
n64x2.>>u             @253:205  i64x2.shr_u
n64x2.+               @253:206  i64x2.add
n64x2.-               @253:209  i64x2.sub
n64x2.*               @253:213  i64x2.mul
n64x2.==              @253:214  i64x2.eq
n64x2.!=              @253:215  i64x2.ne
n64x2.<s              @253:216  i64x2.lt_s
n64x2.>s              @253:217  i64x2.gt_s
n64x2.<=s             @253:218  i64x2.le_s
n64x2.>=s             @253:219  i64x2.ge_s
n64x2.*lo.n32x4s      @253:220  i64x2.extmul_low_i32x4_s
n64x2.*hi.n32x4s      @253:221  i64x2.extmul_high_i32x4_s
n64x2.*lo.n32x4u      @253:222  i64x2.extmul_low_i32x4_u
n64x2.*hi.n32x4u      @253:223  i64x2.extmul_high_i32x4_u
```

## f32x4

```
f32x4.spl             @253:19   f32x4.splat
f32x4.g               @253:31   f32x4.extract_lane
f32x4.s               @253:32   f32x4.replace_lane
f32x4.==              @253:65   f32x4.eq
f32x4.!=              @253:66   f32x4.ne
f32x4.<               @253:67   f32x4.lt
f32x4.>               @253:68   f32x4.gt
f32x4.<=              @253:69   f32x4.le
f32x4.>=              @253:70   f32x4.ge
f32x4.dem.f64x2z      @253:94   f32x4.demote_f64x2_zero
f32x4.ceil            @253:103  f32x4.ceil
f32x4.floor           @253:104  f32x4.floor
f32x4.trunc           @253:105  f32x4.trunc
f32x4.near            @253:106  f32x4.nearest
f32x4.abs             @253:224  f32x4.abs
f32x4.neg             @253:225  f32x4.neg
f32x4.sqrt            @253:227  f32x4.sqrt
f32x4.+               @253:228  f32x4.add
f32x4.-               @253:229  f32x4.sub
f32x4.*               @253:230  f32x4.mul
f32x4./               @253:231  f32x4.div
f32x4.min             @253:232  f32x4.min
f32x4.max             @253:233  f32x4.max
f32x4.pmin            @253:234  f32x4.pmin
f32x4.pmax            @253:235  f32x4.pmax
f32x4.cvt.n32x4s      @253:250  f32x4.convert_i32x4_s
f32x4.cvt.n32x4u      @253:251  f32x4.convert_i32x4_u
```

## f64x2

```
f64x2.spl             @253:20   f64x2.splat
f64x2.g               @253:33   f64x2.extract_lane
f64x2.s               @253:34   f64x2.replace_lane
f64x2.==              @253:71   f64x2.eq
f64x2.!=              @253:72   f64x2.ne
f64x2.<               @253:73   f64x2.lt
f64x2.>               @253:74   f64x2.gt
f64x2.<=              @253:75   f64x2.le
f64x2.>=              @253:76   f64x2.ge
f64x2.prolo.f32x4     @253:95   f64x2.promote_low_f32x4
f64x2.ceil            @253:116  f64x2.ceil
f64x2.floor           @253:117  f64x2.floor
f64x2.trunc           @253:122  f64x2.trunc
f64x2.near            @253:148  f64x2.nearest
f64x2.abs             @253:236  f64x2.abs
f64x2.neg             @253:237  f64x2.neg
f64x2.sqrt            @253:239  f64x2.sqrt
f64x2.+               @253:240  f64x2.add
f64x2.-               @253:241  f64x2.sub
f64x2.*               @253:242  f64x2.mul
f64x2./               @253:243  f64x2.div
f64x2.min             @253:244  f64x2.min
f64x2.max             @253:245  f64x2.max
f64x2.pmin            @253:246  f64x2.pmin
f64x2.pmax            @253:247  f64x2.pmax
f64x2.cvtlo.n32x4s    @253:254  f64x2.convert_low_i32x4_s
f64x2.cvtlo.n32x4u    @253:255  f64x2.convert_low_i32x4_u
```
