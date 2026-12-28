// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// cam-bien.ino: ESP32-S3 đọc cảm biến lực qua HX711, nút dừng khẩn và cửa rào, gửi "số_thô nút cửa" qua USB. Không cần thư viện ngoài.
// ESP32-S3 reads the load cell through an HX711, the emergency stop and the guard door, sends "raw button door" over USB. No library needed.
// Chân: nối đúng bảng trong README.md / pins as in README.md
const int DT_ = 4, SCK_ = 5, KHAN = 6, CUA = 7;   // KHAN, CUA: tiếp điểm nối xuống GND; hở = đang nhấn, cửa mở hay đứt dây / contacts to GND; open = pressed, door open or broken wire

void setup() {
  Serial.begin(115200);
  pinMode(DT_, INPUT_PULLUP);            // HX711 đứt dây thì đọc mức cao, coi như im lặng / a broken wire reads high: silence
  pinMode(SCK_, OUTPUT);
  digitalWrite(SCK_, LOW);
  pinMode(KHAN, INPUT_PULLUP);
  pinMode(CUA, INPUT_PULLUP);
}

void loop() {
  if (digitalRead(DT_) == HIGH) { delay(1); return; }   // chưa có số mới / no new sample yet
  uint32_t v = 0;
  noInterrupts();                                       // SCK cao quá 60 us là HX711 ngủ / SCK high for 60 us puts the HX711 to sleep
  for (int i = 0; i < 25; i++) {                        // 24 bit, xung thứ 25 chọn kênh A độ lợi 128 / 25th pulse: channel A, gain 128
    digitalWrite(SCK_, HIGH); delayMicroseconds(1);
    if (i < 24) v = v << 1 | (digitalRead(DT_) == HIGH ? 1 : 0);
    digitalWrite(SCK_, LOW); delayMicroseconds(1);
  }
  interrupts();
  int32_t n = (int32_t)(v << 8) >> 8;                   // số 24 bit có dấu / sign-extend
  Serial.print(n); Serial.print(' '); Serial.print(digitalRead(KHAN) == HIGH ? 1 : 0);
  Serial.print(' '); Serial.println(digitalRead(CUA) == HIGH ? 1 : 0);
}
