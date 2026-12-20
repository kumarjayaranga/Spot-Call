//! How fast a connection between two Spots sends.
//!
//! The library's default method (CUBIC) takes every lost packet for a full
//! network and slows down. Wi-Fi and mobile lose packets for other reasons:
//! on a 50 Mbps test line that loses 1 in 100, it carried 2 Mbps. The other
//! method (BBR) measures what arrives and carried 45 there, but through the
//! public relays, which hold data back in their own way, it got only a third
//! of what CUBIC gets. So both watch the connection, and the one that allows
//! more at that moment decides.

use iroh::endpoint::{Controller, ControllerFactory, ControllerMetrics, RttEstimator};
use noq_proto::congestion::{Bbr3Config, CubicConfig};
use std::any::Any;
use std::sync::Arc;
use std::time::{Duration, Instant};

#[derive(Debug)]
struct Pace([Box<dyn Controller>; 2]);

impl Controller for Pace {
    fn on_sent(&mut self, now: Instant, bytes: u64, largest_pn: u64) {
        self.0.iter_mut().for_each(|c| c.on_sent(now, bytes, largest_pn));
    }
    fn on_packet_sent(&mut self, now: Instant, bytes: u16, pn: u64) {
        self.0.iter_mut().for_each(|c| c.on_packet_sent(now, bytes, pn));
    }
    fn on_cwnd_limited(&mut self) {
        self.0.iter_mut().for_each(|c| c.on_cwnd_limited());
    }
    fn on_ack(&mut self, now: Instant, sent: Instant, bytes: u64, pn: u64, app_limited: bool, rtt: &RttEstimator) {
        self.0.iter_mut().for_each(|c| c.on_ack(now, sent, bytes, pn, app_limited, rtt));
    }
    fn on_end_acks(&mut self, now: Instant, in_flight: u64, app_limited: bool, largest: Option<u64>) {
        self.0.iter_mut().for_each(|c| c.on_end_acks(now, in_flight, app_limited, largest));
    }
    fn on_congestion_event(&mut self, now: Instant, sent: Instant, persistent: bool, ecn: bool, lost: u64, largest_lost: u64) {
        self.0.iter_mut().for_each(|c| c.on_congestion_event(now, sent, persistent, ecn, lost, largest_lost));
    }
    fn on_packet_lost(&mut self, lost: u16, pn: u64, now: Instant) {
        self.0.iter_mut().for_each(|c| c.on_packet_lost(lost, pn, now));
    }
    fn on_spurious_congestion_event(&mut self) {
        self.0.iter_mut().for_each(|c| c.on_spurious_congestion_event());
    }
    fn on_mtu_update(&mut self, mtu: u16) {
        self.0.iter_mut().for_each(|c| c.on_mtu_update(mtu));
    }
    fn on_ack_frequency_update(&mut self, threshold: u64, max_delay: Duration) {
        self.0.iter_mut().for_each(|c| c.on_ack_frequency_update(threshold, max_delay));
    }
    fn window(&self) -> u64 {
        self.0[0].window().max(self.0[1].window())
    }
    fn metrics(&self) -> ControllerMetrics {
        // Without a rate of its own here, the library spreads the window
        // evenly over a round trip.
        let mut m = ControllerMetrics::default();
        m.congestion_window = self.window();
        m.bandwidth_estimate = self.0[1].metrics().bandwidth_estimate;
        m
    }
    fn clone_box(&self) -> Box<dyn Controller> {
        Box::new(Pace([self.0[0].clone_box(), self.0[1].clone_box()]))
    }
    fn initial_window(&self) -> u64 {
        self.0[0].initial_window()
    }
    fn into_any(self: Box<Self>) -> Box<dyn Any> {
        self
    }
}

#[derive(Debug, Default)]
pub struct PaceConfig {
    cubic: Arc<CubicConfig>,
    bbr: Arc<Bbr3Config>,
}

impl ControllerFactory for PaceConfig {
    fn build(self: Arc<Self>, now: Instant, mtu: u16) -> Box<dyn Controller> {
        Box::new(Pace([self.cubic.clone().build(now, mtu), self.bbr.clone().build(now, mtu)]))
    }
}
