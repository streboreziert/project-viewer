// Night light, for the ATtiny85 at 1 MHz, the way it leaves the factory.
//
// Press the button to step the four lights through off, low, medium and high.
// After an hour they go out by themselves and the chip sleeps until the next press.
//
//   avr-gcc -mmcu=attiny85 -Os -o main.elf main.c
//   avr-objcopy -O ihex main.elf main.hex
//   avrdude -p t85 -c usbasp -U flash:w:main.hex

#define F_CPU 1000000UL
#include <avr/interrupt.h>
#include <avr/io.h>
#include <avr/sleep.h>
#include <util/delay.h>

#define LIGHTS ((1 << PB0) | (1 << PB1) | (1 << PB3) | (1 << PB4))
#define BUTTON (1 << PB2)
#define HOUR (3600UL * 488) // timer overflows in an hour: 1 MHz / 8 / 256 is 488 a second

static const uint8_t steps[] = {0, 12, 60, 255};

static volatile uint8_t level;
static volatile uint32_t left;

ISR(TIMER0_OVF_vect) {
  if (left && !--left) level = 0;
  if (level) PORTB |= LIGHTS;
}

ISR(TIMER0_COMPA_vect) {
  if (level != 255) PORTB &= ~LIGHTS;
}

ISR(PCINT0_vect) {} // only here to wake the chip

static void doze(void) {
  PORTB &= ~LIGHTS;
  TIMSK = 0;
  GIFR = 1 << PCIF;
  GIMSK = 1 << PCIE;
  set_sleep_mode(SLEEP_MODE_PWR_DOWN);
  sleep_mode();
  GIMSK = 0;
  TIMSK = (1 << TOIE0) | (1 << OCIE0A);
}

int main(void) {
  uint8_t step = 0;

  DDRB = LIGHTS;
  PORTB = BUTTON; // pull the button up
  PCMSK = BUTTON;
  ACSR = 1 << ACD; // the comparator would only drain the cell
  TCCR0B = 1 << CS01; // clock / 8
  TIMSK = (1 << TOIE0) | (1 << OCIE0A);
  sei();

  for (;;) {
    if (!level) doze();
    if (!(PINB & BUTTON)) {
      _delay_ms(20);
      if (!(PINB & BUTTON)) {
        step = level ? (step + 1) % sizeof steps : 1;
        OCR0A = steps[step];
        cli();
        level = steps[step];
        left = HOUR;
        sei();
        while (!(PINB & BUTTON)) {
        }
        _delay_ms(20);
      }
    }
  }
}
