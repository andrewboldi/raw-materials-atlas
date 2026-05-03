//! Statistics over price history. All functions are pure and synchronous.

use crate::models::PricePoint;

/// Color bucket assigned to a Z-score for the dashboard's heat map.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ZBucket {
    StrongCheap,     // z <= -1.5
    Cheap,           // -1.5 < z <= -0.5
    Neutral,         // -0.5 < z <  0.5
    Expensive,       // 0.5 <= z <  1.5
    StrongExpensive, // z >= 1.5
    Insufficient,    // not enough history
}

impl ZBucket {
    pub fn classify(z: Option<f64>) -> Self {
        match z {
            None => Self::Insufficient,
            Some(v) if v <= -1.5 => Self::StrongCheap,
            Some(v) if v <= -0.5 => Self::Cheap,
            Some(v) if v < 0.5 => Self::Neutral,
            Some(v) if v < 1.5 => Self::Expensive,
            Some(_) => Self::StrongExpensive,
        }
    }
}

/// Minimum history points required to compute a meaningful Z-score.
pub const MIN_HISTORY_FOR_Z: usize = 30;

/// Trading-days approximation of one year. Used to bound the lookback window.
pub const ONE_YEAR_DAYS: usize = 252;

/// Z-score of the latest observation against the trailing window of up to
/// `ONE_YEAR_DAYS` prior observations (inclusive of the latest). Returns `None`
/// if there are fewer than `MIN_HISTORY_FOR_Z` points or the variance is zero.
pub fn z_score_1y(history: &[PricePoint]) -> Option<f64> {
    if history.len() < MIN_HISTORY_FOR_Z {
        return None;
    }
    let window: &[PricePoint] = if history.len() > ONE_YEAR_DAYS {
        &history[history.len() - ONE_YEAR_DAYS..]
    } else {
        history
    };
    let n = window.len() as f64;
    let mean: f64 = window.iter().map(|p| p.price_usd).sum::<f64>() / n;
    let variance: f64 =
        window.iter().map(|p| (p.price_usd - mean).powi(2)).sum::<f64>() / n;
    let std = variance.sqrt();
    if std <= 1e-12 {
        return None;
    }
    let last = window.last()?.price_usd;
    Some((last - mean) / std)
}

/// Percent change from the previous-day close to the latest close.
/// `None` if fewer than two history points or the previous price is zero.
pub fn change_pct_1d(history: &[PricePoint]) -> Option<f64> {
    if history.len() < 2 {
        return None;
    }
    let prev = history[history.len() - 2].price_usd;
    let last = history[history.len() - 1].price_usd;
    if prev.abs() <= 1e-12 {
        return None;
    }
    Some((last - prev) / prev * 100.0)
}

/// Trailing arithmetic mean over the last `window` points.
pub fn trailing_mean(history: &[PricePoint], window: usize) -> Option<f64> {
    if window == 0 || history.len() < window {
        return None;
    }
    let slice = &history[history.len() - window..];
    let sum: f64 = slice.iter().map(|p| p.price_usd).sum();
    Some(sum / window as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;
    use proptest::prelude::*;

    fn series(prices: &[f64]) -> Vec<PricePoint> {
        prices
            .iter()
            .enumerate()
            .map(|(i, &p)| PricePoint {
                material_id: "x".into(),
                observed_at: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap()
                    + chrono::Duration::days(i as i64),
                price_usd: p,
                source: "test".into(),
            })
            .collect()
    }

    #[test]
    fn z_returns_none_when_history_short() {
        let h = series(&[1.0; 10]);
        assert!(z_score_1y(&h).is_none());
    }

    #[test]
    fn z_returns_none_when_constant() {
        let h = series(&[5.0; 60]);
        assert!(z_score_1y(&h).is_none());
    }

    #[test]
    fn z_classifies_buckets_at_thresholds() {
        // Build a series whose mean=10 and stddev≈1, last value picks the bucket.
        // Using 30 points with values 9,10,11 cycled gives mean ~10 and small std.
        // We instead build deterministically: 30 values normal-ish around 10.
        let mut pts: Vec<f64> = Vec::with_capacity(30);
        for i in 0..30 {
            // Values: 9, 11, 9, 11, ... -> mean = 10, std = 1.
            pts.push(if i % 2 == 0 { 9.0 } else { 11.0 });
        }
        // Replace last with strong-cheap value.
        let mut cheap = pts.clone();
        *cheap.last_mut().unwrap() = 7.5; // (7.5 - 10) / 1 = -2.5
        let z = z_score_1y(&series(&cheap)).unwrap();
        assert!(z < -1.5, "expected strong cheap, got z={z}");
        assert_eq!(ZBucket::classify(Some(z)), ZBucket::StrongCheap);

        let mut expensive = pts.clone();
        *expensive.last_mut().unwrap() = 12.5; // +2.5
        let z = z_score_1y(&series(&expensive)).unwrap();
        assert!(z > 1.5, "expected strong expensive, got z={z}");
        assert_eq!(ZBucket::classify(Some(z)), ZBucket::StrongExpensive);
    }

    #[test]
    fn change_pct_basic() {
        let h = series(&[100.0, 101.0]);
        let c = change_pct_1d(&h).unwrap();
        assert!((c - 1.0).abs() < 1e-9);
        let h = series(&[100.0, 95.0]);
        let c = change_pct_1d(&h).unwrap();
        assert!((c - (-5.0)).abs() < 1e-9);
    }

    #[test]
    fn change_pct_missing_when_short() {
        let h = series(&[100.0]);
        assert!(change_pct_1d(&h).is_none());
    }

    #[test]
    fn trailing_mean_basic() {
        let h = series(&[1.0, 2.0, 3.0, 4.0, 5.0]);
        assert_eq!(trailing_mean(&h, 3), Some(4.0));
        assert_eq!(trailing_mean(&h, 5), Some(3.0));
        assert_eq!(trailing_mean(&h, 6), None);
    }

    #[test]
    fn classify_boundaries() {
        assert_eq!(ZBucket::classify(None), ZBucket::Insufficient);
        assert_eq!(ZBucket::classify(Some(-2.0)), ZBucket::StrongCheap);
        assert_eq!(ZBucket::classify(Some(-1.5)), ZBucket::StrongCheap);
        assert_eq!(ZBucket::classify(Some(-1.0)), ZBucket::Cheap);
        assert_eq!(ZBucket::classify(Some(-0.5)), ZBucket::Cheap);
        assert_eq!(ZBucket::classify(Some(0.0)), ZBucket::Neutral);
        assert_eq!(ZBucket::classify(Some(0.49)), ZBucket::Neutral);
        assert_eq!(ZBucket::classify(Some(0.5)), ZBucket::Expensive);
        assert_eq!(ZBucket::classify(Some(1.49)), ZBucket::Expensive);
        assert_eq!(ZBucket::classify(Some(1.5)), ZBucket::StrongExpensive);
        assert_eq!(ZBucket::classify(Some(3.0)), ZBucket::StrongExpensive);
    }

    proptest! {
        #[test]
        fn z_is_finite_for_varying_series(seed in 0u64..256) {
            // Deterministic pseudo-random series with non-zero variance.
            let mut state = seed.wrapping_mul(2654435761).wrapping_add(1);
            let prices: Vec<f64> = (0..60)
                .map(|_| {
                    state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                    50.0 + ((state >> 33) as f64 / u32::MAX as f64) * 100.0
                })
                .collect();
            let h = series(&prices);
            let z = z_score_1y(&h).unwrap();
            prop_assert!(z.is_finite());
        }
    }
}
