package health

import (
	"context"
	"errors"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
	"github.com/redis/go-redis/v9"
	"go.mongodb.org/mongo-driver/v2/mongo"
)

type Checker interface {
	Name() string
	Check(ctx context.Context) error
}

type ReadinessChecker struct {
	checkers []Checker
	timeout  time.Duration
}

func NewReadinessChecker(checkers ...Checker) *ReadinessChecker {
	return &ReadinessChecker{checkers: checkers, timeout: 2 * time.Second}
}

func (r *ReadinessChecker) WithTimeout(timeout time.Duration) *ReadinessChecker {
	if timeout > 0 {
		r.timeout = timeout
	}
	return r
}

func (r *ReadinessChecker) Add(checker Checker) {
	r.checkers = append(r.checkers, checker)
}

func (r *ReadinessChecker) Check(ctx context.Context) map[string]string {
	status := make(map[string]string, len(r.checkers))
	for _, c := range r.checkers {
		cctx, cancel := context.WithTimeout(ctx, r.timeout)
		err := c.Check(cctx)
		cancel()
		if err != nil {
			status[c.Name()] = err.Error()
		} else {
			status[c.Name()] = "ok"
		}
	}
	return status
}

func (r *ReadinessChecker) IsReady(ctx context.Context) (bool, map[string]string) {
	out := r.Check(ctx)
	for _, v := range out {
		if v != "ok" {
			return false, out
		}
	}
	return true, out
}

type MongoChecker struct {
	client *mongo.Client
}

func NewMongoChecker(client *mongo.Client) *MongoChecker {
	return &MongoChecker{client: client}
}

func (c *MongoChecker) Name() string {
	return "mongo"
}

func (c *MongoChecker) Check(ctx context.Context) error {
	if c.client == nil {
		return errors.New("missing client")
	}
	return c.client.Ping(ctx, nil)
}

type RedisChecker struct {
	client redis.UniversalClient
}

func NewRedisChecker(client redis.UniversalClient) *RedisChecker {
	return &RedisChecker{client: client}
}

func (c *RedisChecker) Name() string {
	return "redis"
}

func (c *RedisChecker) Check(ctx context.Context) error {
	if c.client == nil {
		return errors.New("missing client")
	}
	return c.client.Ping(ctx).Err()
}

type RabbitMQChecker struct {
	channel *amqp.Channel
}

func NewRabbitMQChecker(channel *amqp.Channel) *RabbitMQChecker {
	return &RabbitMQChecker{channel: channel}
}

func (c *RabbitMQChecker) Name() string {
	return "rabbitmq"
}

func (c *RabbitMQChecker) Check(ctx context.Context) error {
	_ = ctx
	if c.channel == nil {
		return errors.New("missing channel")
	}
	if c.channel.IsClosed() {
		return errors.New("channel closed")
	}
	return nil
}

