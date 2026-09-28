// Users Document Schema
var mongoose = require("mongoose");
var bcrypt = require("bcrypt")

var Schema = mongoose.Schema;

var UserSchema = new Schema(
    {
        name: {type: String, required: true, unique: true, trim:true},
        actualName: {type: String, required: true, trim:true},
        password: {type: String, required: true, select: false},
        email: {type: String, required: true, unique: true, trim:true, lowercase: true},
        university: {type: String, trim:true, default: 'Stony Brook University'},
        campus: {type: String, trim:true},
        phone: {type: String, trim:true},
        karma: {type: Number, default: 100},
        isAdmin: {type: Boolean, default: false},
        isVerifiedStudent: {type: Boolean, default: false},
        moderation: {
            status: { type: String, enum: ['active', 'warned', 'suspended', 'banned'], default: 'active' },
            warnings: { type: Number, default: 0 },
            suspendedUntil: { type: Date },
            reason: { type: String, trim: true },
            lastActionAt: { type: Date }
        },
        failedLoginAttempts: { type: Number, default: 0 },
        lockUntil: { type: Date },
        lastLoginIp: { type: String, trim: true },
        lastLoginGeo: {
            country: { type: String, trim: true },
            region: { type: String, trim: true },
            city: { type: String, trim: true },
            source: { type: String, trim: true }
        },
        lastLoginAt: { type: Date },
        knownDevices: [{
            fingerprint: { type: String, required: true },
            label: { type: String, trim: true },
            userAgent: { type: String, trim: true },
            ip: { type: String, trim: true },
            geo: {
                country: { type: String, trim: true },
                region: { type: String, trim: true },
                city: { type: String, trim: true },
                source: { type: String, trim: true }
            },
            firstSeenAt: { type: Date, default: Date.now },
            lastSeenAt: { type: Date, default: Date.now },
            trusted: { type: Boolean, default: true }
        }],
        passwordResetTokenHash: { type: String, select: false },
        passwordResetExpiresAt: { type: Date, select: false },
        emailVerificationTokenHash: { type: String, select: false },
        emailVerificationExpiresAt: { type: Date, select: false },
        mfa: {
            activeChallengeId: { type: String },
            codeHash: { type: String, select: false },
            delivery: { type: String, enum: ['email', 'system'], default: 'email' },
            reason: { type: String, trim: true },
            expiresAt: { type: Date },
            verifiedAt: { type: Date },
            lastSentAt: { type: Date }
        },
        stripe: {
            accountId: { type: String, trim: true },
            payoutsHeldUntil: { type: Date },
            payoutsHeldReason: { type: String, trim: true }
        },
        responseTimeAvgMinutes: { type: Number, default: null },
        responseTimeCount: { type: Number, default: 0 },
        savedSearches: [{
            id: { type: String, required: true },
            name: { type: String, trim: true },
            query: { type: String, trim: true },
            filters: {
                category: { type: Schema.Types.ObjectId, ref: 'Category' },
                condition: { type: String, trim: true },
                minPrice: { type: Number },
                maxPrice: { type: Number },
                campus: { type: String, trim: true },
                allowsMeetup: { type: Boolean },
                allowsShipping: { type: Boolean },
                negotiable: { type: Boolean }
            },
            createdAt: { type: Date, default: Date.now },
            lastCheckedAt: { type: Date }
        }],
        products: [{type: Schema.Types.ObjectId, ref: 'Product'}],
        savedProducts: [{type: Schema.Types.ObjectId, ref: 'Product'}],
        profilePic: {type: String}
    }, {timestamps: true}
);

UserSchema
.virtual('url')
.get(function () {
    return 'users/' + this._id;
});

var BCRYPT_HASH = /^\$2[aby]\$\d{2}\$/;

// Same guarantee as src/models/User.js: never persist a plaintext password.
UserSchema.pre('save', async function () {
    if (!this.isModified('password') || !this.password) return;
    if (BCRYPT_HASH.test(this.password)) return;
    this.password = await bcrypt.hash(this.password, 10);
});

UserSchema.methods.validatePassword = async function (x) {
    return await bcrypt.compare(x, this.password) //x is the possible password being checked
}

UserSchema.methods.isLocked = function () {
    return !!(this.lockUntil && this.lockUntil.getTime() > Date.now());
};

module.exports = mongoose.model('User', UserSchema);